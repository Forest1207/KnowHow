import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {Script,createContext} from 'node:vm';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {createPublicDestinationValidator,createPublicFetch} from '../src/network.mjs';
import {checkDesktopProvider} from '../src/provider-network.mjs';
import {startLocalServer} from '../src/server.mjs';
const nativeFetch=globalThis.fetch,publicRecord={address:'93.184.216.34',family:4};
test('native DNS accepts available IPv4 or IPv6 without contacting DoH',async()=>{
 for(const records of [[publicRecord],[{address:'2606:4700:4700::1111',family:6}]]){
  let calls=0;const transport=()=>assert.fail('HTTP must not run during DNS preflight');
  transport.validateDestination=createPublicDestinationValidator({lookup:async(host,options)=>{calls++;assert.equal(host,'api.example.com');assert.equal(options.all,true);return records;}});
  const attempts=[];await checkDesktopProvider('https://api.example.com/v1',transport,attempts);
  assert.equal(calls,1);assert.deepEqual(attempts,[{resolver:'system',family:'A/AAAA',reason:'public_address'}]);
 }
});
test('native DNS rejects mixed, private, malformed and empty answers before model transmission',async()=>{
 for(const records of [[],[publicRecord,{address:'127.0.0.1',family:4}],[{address:'10.0.0.1',family:4}],[{address:'::ffff:7f00:1',family:6}],[{address:'1.1.1.1',family:6}],null]){
  await assert.rejects(checkDesktopProvider('https://api.example.com',{validateDestination:createPublicDestinationValidator({lookup:async()=>records})}),{status:400});
 }
 let calls=0;const validate=createPublicDestinationValidator({lookup:async()=>{calls++;return[publicRecord];}});
 for(const url of ['http://example.com','https://127.0.0.1','https://example.com:8443','https://user:pass@example.com','https://printer.local'])await assert.rejects(validate(url),{status:400});
 assert.equal(calls,0);
});
test('DNS failures and timeouts are sanitized and a missing secure validator fails closed',async()=>{
 for(const lookup of [async()=>{throw Error('private-marker');},()=>new Promise(()=>{})]){
  const attempts=[];
  await assert.rejects(checkDesktopProvider('https://api.example.com',{validateDestination:createPublicDestinationValidator({lookup,timeoutMs:10})},attempts),e=>e.status===503&&!e.message.includes('private-marker'));
  assert.equal(attempts[0].reason,'dns_unavailable');assert.ok(!JSON.stringify(attempts).includes('private-marker'));
 }
 await assert.rejects(checkDesktopProvider('https://api.example.com',()=>Response.json({})),{status:503});
});
test('actual HTTPS resolves again and never sends credentials after DNS changes to a private address',async()=>{
 let lookups=0,sends=0;
 const transport=createPublicFetch({lookup:async()=>++lookups===1?[publicRecord]:[{address:'127.0.0.1',family:4}],request:()=>{sends++;throw Error('must not send');}});
 await checkDesktopProvider('https://api.example.com',transport);
 await assert.rejects(transport('https://api.example.com/chat/completions',{method:'POST',headers:{Authorization:'Bearer fixture-only'},body:'{}'}));
 assert.equal(lookups,2);assert.equal(sends,0);
});
test('built provider diagnostics, connection test and chat work without any DoH endpoint',async()=>{
 const buildDir=resolve(import.meta.dirname,'../build'),source=await readFile(join(buildDir,'api.mjs'),'utf8');
 assert.ok(!source.includes('cloudflare-dns.com')&&!source.includes('dns.google'));
 assert.match(source,/async function providerCredentials[\s\S]+?await checkPublic\(r.base_url, fetcher\)/);
 const directory=await mkdtemp(join(tmpdir(),'knowhow-dns-rebuild-'));let records=[publicRecord];const sent=[];
 const dummy='fixture-only-'+randomBytes(8).toString('hex');
 const transport=createPublicFetch({lookup:async host=>{assert.equal(host,'api.example.com');return records;},request:(options,callback)=>{
  assert.equal(options.hostname,'api.example.com');sent.push(options);const req=new EventEmitter();req.destroy=()=>{};req.end=()=>queueMicrotask(()=>{
   const response=new PassThrough();Object.assign(response,{statusCode:200,statusMessage:'OK',rawHeaders:['Content-Type','application/json']});callback(response);response.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'Rebuilt DNS fixture reply'}}]}));
  });return req;
 }});
 const server=await startLocalServer({dataDir:directory,buildDir,encryptionKey:randomBytes(32).toString('hex'),fetchImpl:transport});
 const call=async(path,body)=>{const response=await nativeFetch(server.origin+path,{method:'POST',headers:{'x-knowhow-desktop':server.token,origin:server.origin,'content-type':'application/json'},body:JSON.stringify(body)});return{status:response.status,data:await response.json()};};
 try{
  const saved=await call('/api/providers',{name:'DNS fixture',protocol:'openai',baseUrl:'https://api.example.com/v1',model:'test-model',apiKey:dummy});const id=saved.data.providers[0].id;await call('/api/providers/activate',{id});
  const diagnostic=await call('/api/providers/diagnose',{id});assert.equal(diagnostic.data.ok,true);assert.equal(diagnostic.data.attempts[0].resolver,'system');assert.equal(sent.length,0);
  const target={id,expectedProviderId:id,expectedBaseUrl:'https://api.example.com/v1',expectedModel:'test-model',confirmed:true};
  assert.equal((await call('/api/providers/test',target)).status,200);assert.equal(sent.length,1);assert.equal(sent[0].headers.authorization,'Bearer '+dummy);
  const chat=await call('/api/research/chat',{...target,requestId:'dns-'+randomBytes(8).toString('hex'),mode:'chat',question:'Hello'});assert.equal(chat.data.turn.status,'complete');assert.equal(sent.length,2);
  records=[publicRecord,{address:'192.168.1.2',family:4}];const bad=await call('/api/providers/diagnose',{id});assert.equal(bad.data.code,'dns_rejected');assert.equal(sent.length,2);
 }finally{await server.close();await rm(directory,{recursive:true,force:true});}
});
test('diagnostic UI names system DNS and does not call it model connectivity',async()=>{
 const source=await readFile(resolve(import.meta.dirname,'../build/ui/app.js'),'utf8');const code=source.slice(source.indexOf('async function diagnoseProviderNetwork('),source.indexOf('async function testProvider('));const messages=[];
 let result={version:1,ok:true,attempts:[{resolver:'system',family:'A/AAAA',reason:'public_address'}]};
 const context=createContext({busy:false,sessionUser:{role:'owner'},lock(){},renderProviderPanel(){},notify:m=>messages.push(m),api:async()=>result});new Script(code).runInContext(context);
 await context.diagnoseProviderNetwork({id:'fixture'});assert.match(messages.at(-1),/系统 DNS IPv4\/IPv6/);assert.match(messages.at(-1),/尚未验证模型连接/);
 result={version:1,ok:false,attempts:[{resolver:'system',family:'A/AAAA',reason:'dns_unavailable'}]};await context.diagnoseProviderNetwork({id:'fixture'});assert.match(messages.at(-1),/系统 DNS 解析不可用/);assert.doesNotMatch(messages.at(-1),/未知/);
});
