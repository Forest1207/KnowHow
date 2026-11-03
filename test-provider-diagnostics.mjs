import {isolatedWorkspaceGate} from './test-support/legacy-api-gate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import {diagnosePublic,diagnoseProvider} from './lib/providers.mjs';

test('diagnostics expose only bounded safe enums/status, never raw exception text',async()=>{
  const result=await diagnosePublic('https://api.deepseek.com',async()=>{throw new TypeError('secret-token https://private.example/path')});
  assert.equal(result.code,'dns_unavailable');assert.equal(result.attempts.length,4);
  for(const a of result.attempts){assert.equal(a.reason,'fetch');assert.equal(a.exception,'TypeError');assert.deepEqual(Object.keys(a).sort(),['exception','family','reason','resolver'])}
  assert.doesNotMatch(JSON.stringify(result),/secret-token|private.example|deepseek/);
  const http=await diagnosePublic('https://api.deepseek.com',async()=>new Response('sensitive body',{status:403}));
  assert.ok(http.attempts.every(a=>a.reason==='http'&&a.httpStatus===403));
  assert.ok(!JSON.stringify(http).includes('sensitive body'));
});

test('provider diagnosis selects only own base_url and never reads credentials',async()=>{
  let calls=0;
  const E={DB:{prepare(sql){assert.equal(sql,'SELECT base_url FROM ai_providers WHERE id=? AND owner=?');return{bind(id,owner){assert.equal(id,'p');assert.equal(owner,'alice');return{first:async()=>({base_url:'https://api.deepseek.com'})}}}}}};
  const result=await diagnoseProvider(E,'alice','p',async()=>{calls++;return Response.json({Status:0})});
  assert.equal(calls,2);assert.equal(result.code,'dns_rejected');
});

test('owner-only diagnostic API enforces auth, same-origin and valid JSON before invocation',async()=>{
  const {stripTypeScriptTypes}=await import('node:module');
  let source=await readFile('lib/api.ts','utf8');source=isolatedWorkspaceGate+source.replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
  let user=null,calls=0;
  const env={DB:{},BUCKET:{}};
  const strictOrigin=r=>{if(r.headers.get('origin')!=='https://app.test')throw Object.assign(Error('origin'),{status:403})};
  const handle=new Function('env','authRoutes','resolveMember','identity','strictOrigin','diagnoseProvider',stripTypeScriptTypes(source)+'\nreturn handle;')(env,async()=>null,async()=>user,async()=>null,strictOrigin,async(_e,owner,id)=>{calls++;assert.equal(owner,'alice');assert.equal(id,'p');return{ok:true,version:1,attempts:[]}});
  const request=(origin='https://app.test')=>new Request('https://app.test/api/providers/diagnose',{method:'POST',headers:{origin,'content-type':'application/json'},body:'{"id":"p"}'});
  assert.equal((await handle(request())).status,401);
  user={id:'alice',role:'member'};assert.equal((await handle(request())).status,403);
  user.role='owner';assert.equal((await handle(request('https://evil.test'))).status,403);
  assert.equal(calls,0);assert.equal((await handle(request())).status,200);assert.equal(calls,1);
});

test('real workerd accepts manual redirects, validates DNS and rejects redirect responses without following',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'dns-runtime-'));let mf;
  const requests=[];
  try{
    await build({stdin:{contents:`import {diagnosePublic,encrypt,invoke} from './lib/providers.mjs';export default {async fetch(request){if(new URL(request.url).pathname==='/model-redirect'){const E={PKM_PROVIDER_ENCRYPTION_KEY:'ab'.repeat(32)};const row={id:'p',name:'Test',base_url:'https://api.deepseek.com',model:'deepseek-flash',encrypted_key:await encrypt(E,'alice','p','fake-test-credential')};E.DB={prepare(){return{bind(){return{first:async()=>row,run:async()=>({meta:{changes:1}})}}}}};try{return Response.json(await invoke(E,'alice',{id:'p',confirmed:true,test:true,expectedProviderId:'p',expectedBaseUrl:row.base_url,expectedModel:row.model}))}catch(e){return Response.json({status:e.status,message:e.message})}}return Response.json(await diagnosePublic(new URL(request.url).pathname==='/redirect'?'https://redirect.example.com':'https://api.deepseek.com'))}}`,resolveDir:process.cwd(),sourcefile:'entry.mjs'},bundle:true,platform:'node',format:'esm',external:['node:*'],outfile:join(tmp,'worker.mjs')});
    mf=new Miniflare({modules:[{type:'ESModule',path:join(tmp,'worker.mjs'),contents:await readFile(join(tmp,'worker.mjs'),'utf8')}],modulesRoot:tmp,outboundService:async request=>{
      const u=new URL(request.url);requests.push(u);
      assert.notEqual(u.hostname,'must-not-follow.example');
      if(u.hostname==='api.deepseek.com'){
        const value=await request.json();assert.equal(value.thinking.type,'disabled');assert.equal(value.max_tokens,64);assert.equal(value.messages[0].content,'Reply with OK.');
        return new Response('redirect',{status:302,headers:{location:'https://must-not-follow.example/steal'}});
      }
      if(u.searchParams.get('name')==='redirect.example.com')return new Response('redirect',{status:302,headers:{location:'https://must-not-follow.example/steal'}});
      return Response.json({Status:0,Answer:u.searchParams.get('type')==='A'?[{name:'api.deepseek.com',type:1,data:'1.1.1.1'}]:[]});
    },compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat']});
    const success=await(await mf.dispatchFetch('https://local.test')).json();assert.equal(success.ok,true,JSON.stringify(success));assert.equal(success.attempts.length,2);
    const redirect=await(await mf.dispatchFetch('https://local.test/redirect')).json();assert.equal(redirect.ok,false);assert.ok(redirect.attempts.every(a=>a.reason==='http'&&a.httpStatus===302),JSON.stringify(redirect));
    const modelRedirect=await(await mf.dispatchFetch('https://local.test/model-redirect')).json();assert.equal(modelRedirect.status,502);assert.match(modelRedirect.message,/HTTP 302/);assert.doesNotMatch(JSON.stringify(modelRedirect),/fake-test-credential/);
    assert.equal(requests.filter(u=>u.hostname==='api.deepseek.com').length,1);assert.ok(requests.every(u=>u.hostname!=='must-not-follow.example'));
  }finally{await mf?.dispose();await rm(tmp,{recursive:true,force:true})}
});
