import test from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {build} from 'esbuild';
import {readFile,readdir} from 'node:fs/promises';
import {researchBridgeToken} from '../lib/research-protocol.mjs';

test('D1 HTTP: signed claim, actual dialogue execution, event replay and owner isolation',{timeout:30000},async()=>{
 const bundle=await build({stdin:{contents:`
 import {handleJobRequest,handleResearchBridge,executeJob} from './lib/research-jobs.mjs';
 export default {async fetch(request,E){try{
 const path=new URL(request.url).pathname;
 if(path.startsWith('/api/internal/'))return await handleResearchBridge(request,E);
 if(path==='/fixture-execute'){const b=await request.json();return Response.json(await executeJob(E,b.id,b.owner,b.lease_token,{runtimeFactory:(env,owner,guard,deps)=>({callModel:async()=>{await deps.onPhase('正在组织回答');await deps.onText('方差衡量离散程度');return {result:'方差衡量离散程度。',model:'fixture'}}})}))}
 return await handleJobRequest({request,path,E,owner:request.headers.get('x-test-owner')||'alice',guard:async()=>{}})||new Response('Not found',{status:404});
 }catch(e){return Response.json({error:e.message},{status:e.status||500})}}};`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'neutral',external:['node:*']});
 const secret='test-only-research-bridge-secret-000000';
 const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-01-01',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:{RESEARCH_JOBS_ENABLED:'true',RESEARCH_BRIDGE_KEY:secret}});
 try{
 const db=await mf.getD1Database('DB');for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())for(const statement of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint'))if(statement.trim())await db.prepare(statement).run();
 await db.prepare("INSERT INTO members(id,role,active,created_at) VALUES('alice','owner',1,0)").run();
 await db.prepare("INSERT INTO ai_providers(id,owner,name,base_url,model,protocol,encrypted_key,active,created_at) VALUES('p','alice','Fixture','https://example.org/v1','fixture','openai','not-a-key',1,'2026-12-03')").run();
 const input={requestId:'request-http-1',question:'什么是方差？',confirmed:true,mode:'chat',expectedProviderId:'p',expectedBaseUrl:'https://example.org/v1',expectedModel:'fixture'};
 const submit=()=>mf.dispatchFetch('https://local/api/research/jobs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
 const first=await submit();assert.equal(first.status,202);const {job}=await first.json();assert.equal((await (await submit()).json()).job.id,job.id);
 const rejected=await mf.dispatchFetch('https://local/api/internal/research/claim',{method:'POST',body:'{}'});assert.equal(rejected.status,401,await rejected.text());
 const token=await researchBridgeToken(secret,'claim',{});const claim=await mf.dispatchFetch('https://local/api/internal/research/claim',{method:'POST',headers:{Authorization:'Bearer '+token},body:'{}'});assert.equal(claim.status,200);const claimed=(await claim.json()).job;assert.equal(claimed.id,job.id);
 const executed=await mf.dispatchFetch('https://local/fixture-execute',{method:'POST',body:JSON.stringify(claimed)});assert.equal(executed.status,200);assert.equal((await executed.json()).status,'completed');
 const events=await (await mf.dispatchFetch('https://local/api/research/jobs/'+job.id+'/events?after=0')).text();assert.match(events,/event: snapshot/);assert.match(events,/方差衡量离散程度/);assert.match(events,/event: terminal/);
 const ids=[...events.matchAll(/^id: (\d+)/gm)].map(x=>Number(x[1]));const final=ids.at(-1);const resumed=await (await mf.dispatchFetch('https://local/api/research/jobs/'+job.id+'/events?after='+final)).text();assert.doesNotMatch(resumed,/event: snapshot/);assert.match(resumed,/event: terminal/);
 assert.equal((await mf.dispatchFetch('https://local/api/research/jobs/'+job.id,{headers:{'x-test-owner':'bob'}})).status,404);
 }finally{await mf.dispose()}
});
