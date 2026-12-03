import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {persistentRead,persistentCreate,persistentSave,persistentList,branchSelect,conversationExport} from '../lib/research-store.mjs';
import {enqueueJob,claimJob,executeJob,cancelJob,getJob} from '../lib/research-jobs.mjs';
import {readChatStream,visibleDraft} from '../lib/provider-stream.mjs';
import {runDialogue} from '../lib/research-dialogue.mjs';
function database(){const sqlite=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+f,'utf8').replaceAll('--> statement-breakpoint',''));const db={prepare(sql){return {bind(...values){const statement=sqlite.prepare(sql),args=values.map(x=>x===undefined?null:x);return {async first(){return statement.get(...args)||null},async all(){return {results:statement.all(...args)}},async run(){const r=statement.run(...args);return {meta:{changes:Number(r.changes)}}}}}}},async batch(qs){sqlite.exec('BEGIN');try{const r=[];for(const q of qs)r.push(await q.run());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}};sqlite.exec("INSERT INTO members(id,role,active,created_at) VALUES('alice','owner',1,0),('bob','member',1,0); INSERT INTO ai_providers(id,owner,name,base_url,model,protocol,encrypted_key,active,created_at) VALUES('provider','alice','Test','https://example.org/v1','test','openai','test-only',1,'2026-12-03')");return {db,sqlite}}
const guard=async()=>{},input=(requestId='request-00000001')=>({requestId,question:'什么是方差？',confirmed:true,mode:'chat',candidateIds:[],expectedProviderId:'provider',expectedBaseUrl:'https://example.org/v1',expectedModel:'test'});
const conversation=id=>({id,kind:'conversation',title:'测试对话',revision:0,turns:[],latestSessionId:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
const turn=(id,question=id)=>({id,requestId:'request-'+id,question,status:'complete',answer:{text:'答案 '+question,citations:[]},createdAt:new Date().toISOString()});
test('persistent CAS, owner isolation, inline branches and hidden-branch search/export',async()=>{const {db}=database();let r=await persistentCreate(db,'alice',conversation('conv'));r.conversation.turns.push(turn('first'));await persistentSave(db,'alice',r.conversation,r.payload,guard);const stale=r;r=await persistentRead(db,'alice','conv');r.conversation.turns.push(turn('second','隐藏分支'));r.conversation.revision++;await persistentSave(db,'alice',r.conversation,r.payload,guard);await assert.rejects(persistentSave(db,'alice',stale.conversation,stale.payload,guard),/已更新/);await assert.rejects(persistentRead(db,'bob','conv'),e=>e.status===404);await branchSelect(db,'alice','conv','first',1);r=await persistentRead(db,'alice','conv');r.conversation.turns.push(turn('third'));await persistentSave(db,'alice',r.conversation,r.payload,guard);assert.deepEqual((await persistentRead(db,'alice','conv')).conversation.turns.map(t=>t.id),['first','third']);assert.equal((await persistentList(db,'alice',{query:'隐藏'})).conversations[0].hits[0].id,'second');assert.equal((await conversationExport(db,'alice','conv','json')).messages.length,3);assert.doesNotMatch(await conversationExport(db,'alice','conv','markdown'),/隐藏分支/)});
test('temporary migration preserves IDs, citations and evidence dependencies exactly once',async()=>{const {db}=database();const c={...conversation('chat-legacy'),turns:[turn('old')],latestSessionId:'search-old'};await db.prepare('INSERT INTO research_sessions VALUES(?,?,?,?,?)').bind(c.id,'alice',JSON.stringify(c),Date.now(),Date.now()+10000).run();await db.prepare('INSERT INTO research_sessions VALUES(?,?,?,?,?)').bind('search-old','alice',JSON.stringify({id:'search-old',candidates:[]}),Date.now(),Date.now()+10000).run();const a=await persistentRead(db,'alice',c.id),b=await persistentRead(db,'alice',c.id);assert.equal(a.conversation.temporary,false);assert.equal(b.rows.length,1);assert.ok(await db.prepare('SELECT id FROM research_snapshots WHERE id=?').bind('search-old').first());assert.equal((await db.prepare('SELECT id FROM research_sessions WHERE id=?').bind(c.id).all()).results.length,0)});
test('duplicate submit dispatches once and completion is durable',async()=>{const {db}=database(),E={DB:db,RESEARCH_JOBS_ENABLED:'true'};const a=await enqueueJob(E,'alice',input(),guard),b=await enqueueJob(E,'alice',input(),guard);assert.equal(a.job.id,b.job.id);const claim=await claimJob(db);assert.equal(await claimJob(db),null);let calls=0;await executeJob(E,claim.id,'alice',claim.lease_token,{runtimeFactory:()=>({callModel:async()=>{calls++;return {result:'方差衡量数据相对均值的离散程度。',model:'test'}},search:async()=>{throw Error('unexpected search')}})});assert.equal(calls,1);assert.equal((await getJob(db,'alice',a.job.id)).status,'completed');await assert.rejects(executeJob(E,claim.id,'alice',claim.lease_token));assert.equal((await persistentRead(db,'alice',a.job.conversationId)).conversation.turns.length,1)});
test('queued cancel never dispatches; running restart never replays an uncertain call',async()=>{const {db}=database(),E={DB:db,RESEARCH_JOBS_ENABLED:'true'};const a=await enqueueJob(E,'alice',input(),guard);await cancelJob(db,'alice',a.job.id);assert.equal(await claimJob(db),null);const b=await enqueueJob(E,'alice',input('request-00000002'),guard),claim=await claimJob(db);await db.prepare('UPDATE research_jobs SET dispatched_at=1,lease_until=1 WHERE id=?').bind(b.job.id).run();assert.equal(await claimJob(db),null);assert.equal((await getJob(db,'alice',b.job.id)).status,'interrupted');await assert.rejects(executeJob(E,claim.id,'alice',claim.lease_token))});
test('cancellation preserves partial answer and cannot be committed as completed',async()=>{const {db}=database(),E={DB:db,RESEARCH_JOBS_ENABLED:'true'};const a=await enqueueJob(E,'alice',input(),guard),claim=await claimJob(db);await executeJob(E,claim.id,'alice',claim.lease_token,{runtimeFactory:(env,owner,g,deps)=>({callModel:async()=>{await deps.onText('部分回答');await cancelJob(db,owner,claim.id);await g();return {result:'不应完成'}}})});const j=await getJob(db,'alice',a.job.id);assert.equal(j.status,'cancelled');assert.equal(j.partial,'部分回答');const c=(await persistentRead(db,'alice',a.job.conversationId)).conversation;assert.equal(c.pending,undefined);assert.equal(c.turns.at(-1).completionStatus,'cancelled')});
function stream(parts){return new Response(new ReadableStream({start(c){for(const p of parts)c.enqueue(p);c.close()}}),{headers:{'Content-Type':'text/event-stream'}})}
test('UTF8 and SSE split at every byte; metadata is hidden, text is incremental',async()=>{const enc=new TextEncoder();const raw='data: '+JSON.stringify({choices:[{index:0,delta:{content:'中文回答'}}]})+'\r\n\r\ndata: '+JSON.stringify({choices:[{index:0,delta:{content:'<citation_mentions>[]</citation_mentions>'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n';const texts=[];const r=await readChatStream(stream([...enc.encode(raw)].map(b=>new Uint8Array([b]))),{onText:t=>texts.push(visibleDraft(t))});assert.equal(r.choices[0].finish_reason,'stop');assert.deepEqual(texts,['中文回答','中文回答']);assert.equal(visibleDraft('答案<citati'),'答案');assert.equal(visibleDraft('<think>推理'),'')});
test('stream truncation is an error; tool arguments are assembled without becoming prose',async()=>{const enc=new TextEncoder();await assert.rejects(readChatStream(stream([enc.encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')])),/连接中断/);const raw=[{choices:[{delta:{tool_calls:[{index:0,id:'c1',function:{name:'search',arguments:'{"q":'}}]}}]},{choices:[{delta:{tool_calls:[{index:0,function:{arguments:'"x"}'}}]},finish_reason:'tool_calls'}]}].map(x=>'data: '+JSON.stringify(x)+'\n\n').join('')+'data: [DONE]\n\n';const r=await readChatStream(stream([enc.encode(raw)]));assert.equal(r.choices[0].message.tool_calls[0].function.arguments,'{"q":"x"}');assert.equal(r.choices[0].message.content,'')});

test('same request cannot change payload; queued cancellation preserves the question',async()=>{
 const {db}=database(),E={DB:db,RESEARCH_JOBS_ENABLED:'true'},a=await enqueueJob(E,'alice',input(),guard);
 await assert.rejects(enqueueJob(E,'alice',{...input(),question:'另一问题'},guard),/另一条消息/);
 await cancelJob(db,'alice',a.job.id);
 const c=(await persistentRead(db,'alice',a.job.conversationId)).conversation;
 assert.equal(c.turns[0].question,input().question);assert.equal(c.turns[0].completionStatus,'cancelled');
});
test('an expired lease before dispatch can be reclaimed without replaying a model call',async()=>{
 const {db}=database(),E={DB:db,RESEARCH_JOBS_ENABLED:'true'},a=await enqueueJob(E,'alice',input(),guard),old=await claimJob(db);
 await db.prepare('UPDATE research_jobs SET lease_until=1 WHERE id=?').bind(a.job.id).run();
 const next=await claimJob(db);assert.equal(next.id,old.id);assert.notEqual(next.lease_token,old.lease_token);
 await assert.rejects(executeJob(E,old.id,'alice',old.lease_token));
});
test('stop after a saved answer wins before the terminal completion event',async()=>{
 const {db}=database(),E={DB:db,RESEARCH_JOBS_ENABLED:'true'},a=await enqueueJob(E,'alice',input(),guard),lease=await claimJob(db);
 await executeJob(E,lease.id,'alice',lease.lease_token,{runtimeFactory:()=>({}),dialogue:async()=>{
  const r=await persistentRead(db,'alice',a.job.conversationId),t={...turn('race'),requestId:a.job.requestId};r.conversation.turns.push(t);await persistentSave(db,'alice',r.conversation,r.payload,guard);
  await cancelJob(db,'alice',lease.id);return {turn:t};
 }});
 assert.equal((await getJob(db,'alice',lease.id)).status,'cancelled');
 const t=(await persistentRead(db,'alice',a.job.conversationId)).conversation.turns[0];assert.equal(t.status,'error');assert.deepEqual(t.answer.citations,[]);
});
import {uploadChatFile,manageConversation} from '../lib/research-files.mjs';
import {cleanupResearchFiles} from '../lib/research-file-cleanup.mjs';
import {quoteSpanIndices} from '../ui/pdf-quote.mjs';
import {citationSnapshot} from '../lib/project-api.mjs';
test('uploaded evidence is owned, uses extracted page numbers, and survives as saved evidence',async()=>{
 const {db}=database(),objects=new Map(),E={DB:db,RESEARCH_JOBS_ENABLED:'true',BUCKET:{put:async(k,b)=>objects.set(k,b),delete:async k=>objects.delete(k)}};
 const file=await uploadChatFile(new Request('https://local/api/research/files',{method:'POST',headers:{'x-filename':'paper.pdf'},body:'test bytes'}),E,'alice',async()=>({pageTexts:[{page:3,text:'真实摘录'}]}),guard);
 const a=await enqueueJob(E,'alice',{...input(),attachmentId:file.id,attachmentPages:[{page:99,excerpt:'伪造'}]},guard);
 const persisted=JSON.parse((await getJob(db,'alice',a.job.id)).input);assert.equal(persisted.attachmentPages[0].page,3);assert.equal(persisted.context,'[第 3 页]\n真实摘录');
 await cancelJob(db,'alice',a.job.id);
 const r=await persistentRead(db,'alice',a.job.conversationId),t=turn('citation');t.answer.citations=[{number:1,title:'paper.pdf',attachmentId:file.id,passages:[{page:3,section:'第 3 页',excerpt:'真实摘录',evidenceLevel:'fulltext_passages'}]}];r.conversation.turns.push(t);await persistentSave(db,'alice',r.conversation,r.payload,guard);
 const source=await citationSnapshot(db,'alice',{conversationId:r.conversation.id,turnId:t.id,number:1,quote:'真实摘录'});assert.equal(source.attachmentId,file.id);assert.equal(source.page,3);
 await assert.rejects(citationSnapshot(db,'bob',{conversationId:r.conversation.id,turnId:t.id,number:1}),e=>e.status===404);
 await manageConversation({request:new Request('https://local',{method:'DELETE'}),path:'/api/research/conversations/'+r.conversation.id,E,owner:'alice',guard});
 assert.equal(objects.size,1);assert.equal((await db.prepare('SELECT retained FROM research_chat_files WHERE id=?').bind(file.id).first()).retained,1);
});
test('failed object deletion is durably retried after conversation access is removed',async()=>{
 const {db}=database();let unavailable=true,deletes=0;const E={DB:db,BUCKET:{delete:async()=>{deletes++;if(unavailable)throw Error('temporary failure')}}};
 await persistentCreate(db,'alice',conversation('cleanup'));
 await db.prepare('INSERT INTO research_chat_files(id,owner,conversation_id,name,mime,object_key,text,pages,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind('file','alice','cleanup','a.txt','text/plain','alice/research/file','text','[]',1).run();
 await manageConversation({request:new Request('https://local',{method:'DELETE'}),path:'/api/research/conversations/cleanup',E,owner:'alice',guard});
 await assert.rejects(persistentRead(db,'alice','cleanup'),e=>e.status===404);
 assert.equal((await db.prepare('SELECT * FROM research_file_cleanup WHERE owner=?').bind('alice').all()).results.length,1);
 unavailable=false;await cleanupResearchFiles(E);assert.equal(deletes,2);assert.equal((await db.prepare('SELECT * FROM research_file_cleanup WHERE owner=?').bind('alice').all()).results.length,0);
});
test('PDF excerpt highlighting matches only the actual normalized text',()=>{
 assert.deepEqual(quoteSpanIndices(['前文','研究 ','结果','。后文'],'研究\n结果'),[1,2]);
 assert.deepEqual(quoteSpanIndices(['真实原文'],'伪造摘录'),[]);
});

import {encrypt,invoke} from '../lib/providers.mjs';
test('provider integration streams prose with tools advertised without exposing tool arguments',async()=>{
 const {db}=database(),E={DB:db,PKM_PROVIDER_ENCRYPTION_KEY:'ab'.repeat(32)},fakeKey='fixture-only-not-a-real-api-key';
 await db.prepare('UPDATE ai_providers SET encrypted_key=? WHERE id=?').bind(await encrypt(E,'alice','provider',fakeKey),'provider').run();
 const chunks=[],enc=new TextEncoder();let calls=0;
 const fetcher=async(url,options)=>{
  if(!String(url).endsWith('/chat/completions')){const u=new URL(url),type=u.searchParams.get('type');return Response.json({Status:0,Question:[{name:'example.org',type:type==='AAAA'?28:1}],Answer:type==='AAAA'?[]:[{name:'example.org',type:1,data:'93.184.216.34'}]})}
  calls++;assert.equal(JSON.parse(options.body).stream,true);
  return stream([enc.encode('data: '+JSON.stringify({choices:[{delta:{content:'实际正文'}}]})+'\n\ndata: '+JSON.stringify({choices:[{delta:{content:'<citation_mentions>[]</citation_mentions>'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')]);
 };
 const result=await invoke(E,'alice',{id:'provider',...input(),messages:[{role:'user',content:'问题'}],dialogue:true,tools:[{type:'function',function:{name:'search'}}],onText:async t=>chunks.push(t)},fetcher);
 assert.equal(calls,1);assert.deepEqual(chunks,['实际正文','实际正文']);assert.ok(result.result.includes('实际正文'));
});

import {createResearchWorker} from '../research-worker/server.mjs';
test('worker runs distinct conversations concurrently and stops without replay',async()=>{
 let claims=0;const executions=[],controllers=[];
 const worker=createResearchWorker({origin:'https://example.org',secret:'test-only-bridge-secret-with-32-characters',interval:5,concurrency:2,fetchImpl:async(url)=>{
  const action=new URL(url).pathname.split('/').at(-1);
  if(action==='claim'){claims++;return Response.json({job:claims<=2?{id:'job-'+claims,owner:'alice',lease_token:'lease-'+claims}:null})}
  if(action==='execute'){executions.push(url);return new Response(new ReadableStream({start(c){controllers.push(c)}}))}
  if(action==='health')return Response.json({ready:true});
  return Response.json({active:true});
 }});
 try{
  const until=Date.now()+2000;while(controllers.length<2&&Date.now()<until)await new Promise(r=>setTimeout(r,10));
  assert.equal(worker.active,2);assert.equal(executions.length,2);
  worker.stop();controllers.forEach(c=>c.close());await new Promise(r=>setTimeout(r,20));assert.equal(worker.active,0);assert.equal(executions.length,2);
 }finally{worker.stop();for(const c of controllers)try{c.close()}catch{}}
});

test('unfiltered history treats missing URL parameters as empty filters',async()=>{const {db}=database();await persistentCreate(db,'alice',conversation('history'));assert.equal((await persistentList(db,'alice',{query:null,project:null,offset:null})).conversations.length,1)});

test('a provider failure preserves partial text in the stored failed turn',async()=>{
 const {db}=database(),E={DB:db,RESEARCH_JOBS_ENABLED:'true'},a=await enqueueJob(E,'alice',input(),guard),lease=await claimJob(db);
 await executeJob(E,lease.id,'alice',lease.lease_token,{runtimeFactory:(env,owner,g,deps)=>({callModel:async()=>{await deps.onText('连接断开前的正文');throw Error('上游连接中断')}})});
 const j=await getJob(db,'alice',a.job.id),c=(await persistentRead(db,'alice',a.job.conversationId)).conversation;
 assert.equal(j.status,'failed');assert.equal(j.partial,'连接断开前的正文');assert.equal(c.turns.at(-1).answer.text,j.partial);assert.equal(c.turns.at(-1).completionStatus,'failed');
});

test('branch switching past an interrupted turn retains only its own prior attachment',async()=>{
 const {db}=database();let r=await persistentCreate(db,'alice',conversation('files-branch'));
 const first={...turn('attached'),attachmentSnapshot:{id:'file-a'},sessionId:'session-a'},interrupted={...turn('interrupted'),status:'error'};
 r.conversation.turns.push(first,interrupted);await persistentSave(db,'alice',r.conversation,r.payload,guard);
 const c=await branchSelect(db,'alice','files-branch','interrupted',0);assert.equal(c.attachment.id,'file-a');assert.equal(c.latestSessionId,'session-a');
 const root=await branchSelect(db,'alice','files-branch',null,c.revision);assert.equal(root.attachment,null);assert.equal(root.latestSessionId,null);
});
