import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, access, mkdir, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createLiteratureBridge, unpackedScriptPath } from '../src/literature.mjs';
const serviceDir = fileURLToPath(new URL('../../services/literature-agent/', import.meta.url));
const origin = 'https://knowhow-literature.internal';
const key = 'a'.repeat(64);
const request = { question: 'test', llm: { base_url: 'https://api.example.com/v1', model: 'test', api_key: 'secret-real-key' } };
const post = body => ({ method: 'POST', headers: { 'x-knowhow-job-key': key }, body: JSON.stringify(body) });

test('disabled without local Python', async () => {
  const b = await createLiteratureBridge({});
  assert.equal(b.enabled, false);
  assert.equal((await b.fetch(origin)).status, 503);
});

test('stdio credentials isolation, exact model routing and forbidden URL rejection', {skip: process.platform === 'win32' ? 'Unix shebang fixture only' : false}, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'knowhow-bridge-test-'));
  const executable = join(dir, 'fake-python');
  await writeFile(executable, `#!/usr/bin/env node
const rl = require('node:readline').createInterface({input: process.stdin});
const send = m => process.stdout.write(JSON.stringify(m)+'\\n');
let pending;
send({type:'ready'});
rl.on('line', line => {
 const m=JSON.parse(line);
 if(m.type==='request') {
  if(m.method==='POST') {
   if(JSON.stringify(m).includes('secret-real-key') || m.payload.llm.base_url!=='https://model.knowhow.invalid') process.exit(2);
   pending=m;
   send({type:'http', id:'out', job:m.key, method:'POST', url:'https://model.knowhow.invalid/chat/completions',headers:{authorization:'DO NOT TRUST','content-type':'application/json'},body:Buffer.from('{}').toString('base64')});
  } else if(m.method==='DELETE') send({type:'result',id:m.id,status:200,body:{status:'cancelled'}});
 } else if(m.type==='http_result') {
  send({type:'result',id:pending.id,status:202,body:{jobId:pending.key,status:'running',upstream:m.status,headers:m.headers,errorBody:m.body}});
 }
});
`, { mode: 0o700 });
  let calls = 0;
  const b = await createLiteratureBridge({ python: executable, serviceDir: dir, publicFetch: async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.example.com/v1/chat/completions');
    assert.equal(init.headers.authorization, 'Bearer secret-real-key');
    assert.equal(init.redirect, 'error');
    return calls===1 ? new Response('{}') : new Response('secret-real-key upstream details',{status:429,headers:{'retry-after':'3'}});
  } });
  try {
    assert.equal(b.enabled, true);
    assert.equal((await b.fetch(origin+'/v1/jobs', post(request))).status, 202);
    assert.equal(calls, 1);
    const second = post(request); second.headers['x-knowhow-job-key']='b'.repeat(64);
    const limited = await (await b.fetch(origin+'/v1/jobs',second)).json();
    assert.equal(limited.upstream,429);
    assert.equal(limited.headers['retry-after'],'3');
    assert.ok(!Buffer.from(limited.errorBody,'base64').toString().includes('secret-real-key'));
    const controller=new AbortController();
    const aborted=b.fetch(origin+'/v1/jobs/'+key,{signal:controller.signal});
    setTimeout(()=>controller.abort(),5);
    await assert.rejects(aborted,{name:'AbortError'});
    assert.equal((await b.fetch(origin+'/v1/jobs', post({...request, question:'different'}))).status, 409);
    assert.equal((await b.fetch('https://example.com/v1/jobs', post(request))).status, 400);
    assert.equal((await b.fetch(origin+'/v1/jobs', post({...request,llm:{...request.llm,base_url:'http://127.0.0.1'}}))).status, 400);
    assert.equal((await (await b.fetch(origin+'/v1/jobs/'+key,{method:'DELETE'})).json()).status, 'cancelled');
  } finally { await b.close(); await rm(dir,{recursive:true,force:true}); }
});

test('real Python engine boots, validates, starts and cancels without paid calls', { timeout: 70000 }, async t => {
  const python = process.env.KNOWHOW_TEST_PYTHON || '/tmp/knowhow-paperqa-env/bin/python';
  try { await access(python); execFileSync(python, ['-I','-c', 'import langgraph, paperqa, httpx'], {stdio:'ignore'}); } catch (error) { if (process.env.KNOWHOW_TEST_PYTHON) throw error; t.skip('optional Python environment or engine dependencies unavailable'); return; }
  const b = await createLiteratureBridge({ python, serviceDir: serviceDir, publicFetch: async () => new Response('{}',{status:503}) });
  try {
    assert.equal(b.enabled, true, 'installed pinned environment must boot');
    assert.equal((await b.fetch(origin+'/v1/jobs/'+key)).status,404);
    assert.equal((await b.fetch(origin+'/v1/jobs/'+key,{method:'PATCH'})).status,404);
    assert.equal((await b.fetch(origin+'/v1/jobs',{...post(request),body:Buffer.from([0xff])})).status,400);
    assert.equal((await b.fetch(origin+'/v1/jobs',{...post(request),body:Buffer.alloc(2*1024*1024+1)})).status,413);
    assert.equal((await b.fetch(origin+'/v1/jobs',post({...request,question:''}))).status,400);
    const valid = await b.fetch(origin+'/v1/jobs',post(request));
    // Invalid requests must not reserve the identifier in the Node credentials map.
    assert.equal(valid.status,202);
    const cancelled = await b.fetch(origin+'/v1/jobs/'+key,{method:'DELETE'});
    assert.equal(cancelled.status,200);
    assert.equal((await cancelled.json()).status,'cancelled');
  } finally { await b.close(); }
});


test('real stdio transport carries HTTP and blocks socket escape', { timeout: 20000 }, async t => {
  const python = process.env.KNOWHOW_TEST_PYTHON || '/tmp/knowhow-paperqa-env/bin/python';
  try { execFileSync(python, ['-I','-c','import httpx'], {stdio:'ignore'}); } catch (error) { if (process.env.KNOWHOW_TEST_PYTHON) throw error; t.skip('httpx environment unavailable'); return; }
  const dir = await mkdtemp(join(tmpdir(),'knowhow-python-test-'));
  await mkdir(join(dir,'app'));
  await writeFile(join(dir,'app','__init__.py'),'');
  await writeFile(join(dir,'app','llm.py'),'class LLMError(Exception): pass\n');
  for (const name of ['jobs.py','progress.py']) await copyFile(resolve(serviceDir,'app',name),join(dir,'app',name));
  await writeFile(join(dir,'app','main.py'), `
import socket
import httpx
from types import SimpleNamespace
from .jobs import JobStore
jobs=JobStore()
def job_key(k): return k
class SearchRequest:
    @staticmethod
    def model_validate(value):
        result=SearchRequest()
        result.value=value
        result.llm=SimpleNamespace(**value['llm'])
        result.budgetSeconds=30
        return result
    def model_dump(self, **kwargs): return self.value
async def search(req):
    blocked=False
    try:
        socket.getaddrinfo('localhost',80)
    except PermissionError:
        blocked=True
    async with httpx.AsyncClient() as client:
        response=await client.post(req.llm.base_url+'/chat/completions',json={'test':True})
    return {'blocked':blocked,'answer':response.json()}
`);
  const b = await createLiteratureBridge({python,serviceDir:dir,publicFetch:async (url,init) => {
    assert.equal(url,'https://api.example.com/v1/chat/completions');
    assert.equal(init.headers.authorization,'Bearer secret-real-key');
    return new Response(JSON.stringify({text:'管道测试'}));
  }});
  try {
    assert.equal(b.enabled,true);
    assert.equal((await b.fetch(origin+'/v1/jobs',post(request))).status,202);
    let view;
    for(let i=0;i<100;i++) {
      view=await (await b.fetch(origin+'/v1/jobs/'+key)).json();
      if(view.status!=='running') break;
      await new Promise(r=>setTimeout(r,20));
    }
    assert.equal(view.status,'completed');
    assert.equal(view.result.blocked,true);
    assert.equal(view.result.answer.text,'管道测试');
  } finally { await b.close(); await rm(dir,{recursive:true,force:true}); }
});

test('full native LangGraph/Biomni/PaperQA research through stdio with mock HTTP', { timeout: 70000 }, async t => {
  const python = process.env.KNOWHOW_TEST_PYTHON;
  if (!python) { t.skip('set KNOWHOW_TEST_PYTHON to complete engine environment'); return; }
  let calls=0, reviews=0;
  const b=await createLiteratureBridge({python,serviceDir:serviceDir,publicFetch:async (url,init)=>{
    if(url.includes('/PMC456/fullTextXML')) return new Response('<article><front><article-meta><article-id pub-id-type="pmid">456</article-id><article-id pub-id-type="pmc">456</article-id></article-meta></front><body><sec><title>Methods</title><p>'+ 'The dose was 50 mg. Treatment lasted 5 days. '.repeat(10)+'</p></sec></body></article>',{headers:{'content-type':'application/xml'}});
    assert.equal(url,'https://api.deepseek.com/v1/chat/completions');
    assert.equal(init.headers.authorization,'Bearer secret-real-key');
    const body=JSON.parse(Buffer.from(init.body).toString()), messages=body.messages;
    assert.deepEqual(body.thinking,{type:'disabled'});
    const prompt=messages.map(m=>m.content||'').join('\n');
    let message, finish='stop'; calls++;
    if(body.tools){
      const n=messages.filter(m=>m.role==='tool').length;
      const [name,args]=[['read_papers',{paper_ids:['p1']}],['gather_evidence',{question:'dose and duration'}],['gen_answer',{}],['complete',{has_successful_answer:true}]][Math.min(n,3)];
      message={role:'assistant',content:null,tool_calls:[{id:'tool'+n,type:'function',function:{name,arguments:JSON.stringify(args)}}]}; finish='tool_calls';
    } else if(prompt.includes('AVAILABLE TOOLS:')) message={role:'assistant',content:'TOOLS: [1,3]\nDATA_LAKE: []\nLIBRARIES: []\n{"objectives":["dose","duration"]}'};
    else if(prompt.includes('Check which requested objectives')){
      reviews++; const k=prompt.match(/pqac-[a-z0-9]{8}/)?.[0];
      message={role:'assistant',content:JSON.stringify({coverage:[{objective:0,status:'supported',evidenceKeys:[k]},{objective:1,status:'supported',evidenceKeys:[k]}],supplement:false})};
    } else if(prompt.includes('relevance_score')) message={role:'assistant',content:JSON.stringify({summary:'The dose was 50 mg and duration 5 days.',relevance_score:9})};
    else if(prompt.includes('Valid Keys:')) { const k=prompt.match(/Valid Keys:\s*([^\n]+)/)?.[1].match(/pqac-[a-z0-9]{8}/)?.[0]; message={role:'assistant',content:`The dose was 50 mg and duration 5 days (${k}).`}; }
    else throw new Error('unexpected mock model request');
    return new Response(JSON.stringify({id:String(calls),object:'chat.completion',created:0,model:body.model,choices:[{index:0,finish_reason:finish,message}],usage:{prompt_tokens:100,completion_tokens:30,total_tokens:130}}));
  }});
  try {
    assert.equal(b.enabled,true);
    const payload={...request,llm:{...request.llm,base_url:'https://api.deepseek.com/v1',model:'gpt-4o-mini'},question:'What dose and duration were reported?',budgetSeconds:30,seeds:[{title:'Source paper',pmid:'456',pmcid:'PMC456',source:'EuropePMC',abstract:'Study of treatment.',date:'2025'}]};
    assert.equal((await b.fetch(origin+'/v1/jobs',post(payload))).status,202);
    let view;
    for(let i=0;i<500;i++){
      view=await(await b.fetch(origin+'/v1/jobs/'+key)).json();
      if(view.status!=='running') break;
      await new Promise(r=>setTimeout(r,50));
    }
    assert.equal(view.status,'completed',JSON.stringify(view));
    assert.equal(view.result.method,'langgraph_paperqa2_agent');
    assert.equal(view.result.answer.status,'success',JSON.stringify(view.result));
    assert.match(view.result.answer.text,/50 mg/);
    assert.ok(reviews>0);
    assert.equal(view.result.stats.modelCalls,calls);
    const duplicate=await(await b.fetch(origin+'/v1/jobs',post(payload))).json();
    assert.equal(duplicate.status,'completed');
    assert.equal(view.result.stats.modelCalls,calls,'duplicate must not rerun a terminal job');
  } finally { await b.close(); }
});


test('malformed UTF-8 and oversized child messages fail closed', {skip:process.platform==='win32' ? 'Unix shebang fixture only' : false}, async () => {
  const dir=await mkdtemp(join(tmpdir(),'knowhow-protocol-test-'));
  try {
    for(const expression of ['Buffer.from([0xff])','Buffer.alloc(16*1024*1024+1,120)']) {
      const executable=join(dir,'fake-python');
      await writeFile(executable,`#!/usr/bin/env node
process.stdin.resume(); process.stdout.write(${expression});
`,{mode:0o700});
      const b=await createLiteratureBridge({python:executable,serviceDir:dir,publicFetch:async()=>{throw new Error('must not call network');}});
      assert.equal(b.enabled,false);
      assert.equal((await b.fetch(origin+'/v1/jobs/'+key)).status,503);
      await b.close();
    }
  } finally { await rm(dir,{recursive:true,force:true}); }
});


test('external Python uses unpacked ASAR path segments only', () => {
  assert.equal(unpackedScriptPath('/Apps/app.asar/python/bridge.py'),'/Apps/app.asar.unpacked/python/bridge.py');
  assert.equal(unpackedScriptPath(String.raw`C:\Apps\app.asar\python\bridge.py`),String.raw`C:\Apps\app.asar.unpacked\python\bridge.py`);
  assert.equal(unpackedScriptPath('/Apps/my-app.asar/python/app.asar.py'),'/Apps/my-app.asar/python/app.asar.py');
  assert.equal(unpackedScriptPath('/Apps/app.asar.unpacked/python/bridge.py'),'/Apps/app.asar.unpacked/python/bridge.py');
});
