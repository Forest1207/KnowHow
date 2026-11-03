// Local workerd smoke test only. Does not use credentials, external requests or models.
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
if(!process.argv[2])throw Error('Usage: node scripts/check-pdf-extraction.mjs <local.pdf>');
const tmp=await mkdtemp(join(tmpdir(),'pkm-extraction-'));
const built=await build({stdin:{contents:"import {extractPDF} from './lib/ai-attachments.mjs'; export default {async fetch(request){try{const result=await extractPDF(new Uint8Array(await request.arrayBuffer()));return Response.json({pages:result.pages,characters:result.text.length,firstLine:result.text.split('\\n').slice(0,2).join(' ')})}catch(e){return Response.json({error:e.message},{status:400})}}};",resolveDir:process.cwd()},bundle:true,format:'esm',platform:'browser',write:false});
const mf=new Miniflare({modulesRoot:tmp,modules:[{type:'ESModule',path:join(tmp,'worker.mjs'),contents:built.outputFiles[0].text}],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat']});
try{const response=await mf.dispatchFetch('https://local.test',{method:'POST',body:await readFile(process.argv[2])});console.log(response.status,await response.text());if(!response.ok)process.exitCode=1}finally{await mf.dispose();await rm(tmp,{recursive:true,force:true})}
