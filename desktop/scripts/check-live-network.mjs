// Explicit public-network check. Never reads API keys, cookies or existing data.
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {openLocalStorage} from '../src/storage.mjs';
import {publicFetch} from '../src/network.mjs';
import {createFulltextService} from '../build/fulltext.mjs';
const directory = await mkdtemp(join(tmpdir(), 'knowhow-live-'));
let storage, fulltext; const results = [];
try {
  try {
    const response = await publicFetch('https://example.com/', {signal: AbortSignal.timeout(20000)});
    results.push({check:'public_https',passed:response.ok && (await response.arrayBuffer()).byteLength > 0,status:response.status});
  } catch(error) { results.push({check:'public_https',passed:false,error:error.message}); }
  storage = openLocalStorage(directory, resolve(import.meta.dirname,'../build/migrations'));
  const state={items:[{id:'live-paper',type:'paper',title:'Attention Is All You Need',arxiv:'1706.03762',attachments:[]}]};
  await storage.DB.prepare('INSERT INTO workspaces(owner,payload,revision,updated_at) VALUES(?,?,?,?)').bind('local-device',JSON.stringify(state),1,new Date().toISOString()).run();
  fulltext=await createFulltextService({storage,fetchImpl:publicFetch,timeoutMs:45000});
  const request=()=>new Request('http://127.0.0.1/api/identifiers/attach',{method:'POST',body:JSON.stringify({itemId:'live-paper'})});
  const first=await(await fulltext.handle(request())).json();
  const second=first.attached?await(await fulltext.handle(request())).json():null;
  results.push({check:'public_arxiv_pdf',passed:first.attached===true,bytes:first.attachment?.size,code:first.code});
  results.push(second ? {check:'local_duplicate',passed:second.existing===true} : {check:'local_duplicate',skipped:true,reason:'No live PDF was downloaded'});
} catch(error){results.push({check:'live_network',passed:false,error:error.message});}
finally{await fulltext?.close();storage?.close();await rm(directory,{recursive:true,force:true});}
console.log(JSON.stringify({live:true,containsModelRequest:false,results},null,2));
if(results.some(x=>x.passed===false))process.exitCode=1;
