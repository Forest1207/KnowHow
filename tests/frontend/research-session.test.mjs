import {test} from 'node:test';import assert from 'node:assert/strict';
import {createEventDecoder} from '../../ui/features/research/event-stream.mjs';
import {createResearchSession} from '../../ui/features/research/session-controller.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const encode=text=>new TextEncoder().encode(text);
await test('SSE decoder handles CRLF and UTF-8 divided at every byte',()=>{const decoder=createEventDecoder(),events=[];for(const byte of encode('id: 1\r\nevent: snapshot\r\ndata: {"text":"研究"}\r\n\r\n'))events.push(...decoder.push(new Uint8Array([byte])));assert.deepEqual(events,[{id:'1',type:'snapshot',data:'{"text":"研究"}'}])});
await test('SSE framing preserves multiline data and ignores heartbeat comments',()=>{const decoder=createEventDecoder();const events=decoder.push(encode(': ping\n\nid: 2\nevent: stage\ndata: {\ndata: "phase":"检索"}\n\n'));assert.equal(events.length,1);assert.deepEqual(JSON.parse(events[0].data),{phase:'检索'});assert.equal(events[0].id,'2')});
await test('SSE incomplete events are not dispatched at EOF',()=>{const decoder=createEventDecoder();assert.deepEqual(decoder.push(encode('id: 3\ndata: {"partial":true}')),[]);assert.deepEqual(decoder.finish(),[])});
function fixture(){const host={session:{user:{id:'user'},epoch:1,expired:false},researchEpoch:1,researchOwner:'user',workspace:{busy:false},route:{view:'library'},researchQuestion:'question',researchFile:null,researchConversation:null,researchRetry:null,researchUncertainId:'',researchHistory:[],researchPending:false,researchLoading:false,researchStage:'',researchError:'',researchSends:new Map(),researchComposerDrafts:new Map(),researchProgressPolls:new Set(),researchFocus:new Set(),researchProviders:[{id:'provider',active:true,hasKey:true}],researchMode:'auto',researchAnswerStyle:'auto',researchJobsCapability:null,RESEARCH_OBSERVE_MS:1000,RESEARCH_PENDING_TTL_MS:1000,projectRequest:()=>({}),providerSnapshot:()=>({expectedProviderId:'provider'}),rememberResearchConversation(){},researchRefresh(){},researchStorageKey:()=> 'test-research',researchSetSession(value){host.researchSession=value},researchNavigationBlocked:()=>false,leaveCurrentResearch(){},notify(){},expireSession(){host.session.expired=true}};host.stopResearchObservation=()=>{clearTimeout(host.researchObserver?.timer);host.researchObserver=null};host.stopResearchJobObservation=()=>{host.researchJobController?.abort();host.researchJobController=null};const ports={researchLiveView(){},updateLiveProcess(){},updateResearchJobView(){},renderResearchSidebar(){}};return {host,ports,controller:createResearchSession(host,ports),close(){host.stopResearchObservation();host.stopResearchJobObservation()}}}
const completed=(id,requestId)=>({conversation:{id,title:'Result',turns:[{requestId,status:'complete'}]},session:null});
await test('duplicate submit during a pending request dispatches only one chat call',async()=>{const f=fixture();try{const wait=deferred();let calls=0,payload;f.host.api=async(path,options)=>{assert.equal(path,'/api/research/chat');calls++;payload=JSON.parse(options.body);return wait.promise};const first=f.controller.aiResearchSearch();await f.controller.aiResearchSearch();assert.equal(calls,1);wait.resolve(completed('chat-'+payload.requestId,payload.requestId));await first;assert.equal(f.host.researchPending,false);assert.equal(f.host.researchRetry,null);assert.equal(f.host.researchSends.size,0)}finally{f.close()}});
await test('an older chat response cannot clear a newer conversations generation state',async()=>{const f=fixture();try{const wait=deferred();let payload;f.host.api=async(path,options)=>{payload=JSON.parse(options.body);return wait.promise};const first=f.controller.aiResearchSearch();f.host.researchEpoch++;f.host.researchConversation={id:'new-chat'};f.host.researchRetry={requestId:'new-request'};f.host.researchStage='responding';f.host.researchPending=true;wait.resolve(completed('chat-'+payload.requestId,payload.requestId));await first;assert.equal(f.host.researchConversation.id,'new-chat');assert.equal(f.host.researchPending,true);assert.equal(f.host.researchRetry.requestId,'new-request')}finally{f.close()}});
await test('uncertain chat result recovers through reads without resubmitting generation',async()=>{const f=fixture();let deadline;try{const restored=deferred();let requestId;const paths=[];f.host.api=async(path,options)=>{paths.push([path,options?.method||'GET']);if(path==='/api/research/chat'){requestId=JSON.parse(options.body).requestId;throw Object.assign(Error('network lost'),{status:503})}return completed('chat-'+requestId,requestId)};f.host.researchRefresh=()=>{if(f.host.researchConversation?.turns?.length)restored.resolve()};await f.controller.aiResearchSearch();await Promise.race([restored.promise,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('recovery did not complete')),1000)})]);assert.equal(paths.filter(([path])=>path==='/api/research/chat').length,1);assert.equal(paths.filter(([,method])=>method==='POST').length,1);assert.ok(paths.some(([path,method])=>path.startsWith('/api/research/conversations/')&&method==='GET'));assert.equal(f.host.researchError,'')}finally{clearTimeout(deadline);f.close()}});
await test('recovered answer does not release an unrelated attachment upload',()=>{const f=fixture();try{f.host.researchConversation={id:'chat'};f.host.researchRetry={requestId:'request'};f.host.researchPending=true;f.host.researchStage='reading';assert.equal(f.controller.adoptResearchResult(completed('chat','request'),1,'user','request','chat'),true);assert.equal(f.host.researchPending,true);assert.equal(f.host.researchStage,'reading')}finally{f.close()}});
await test('stale stream errors cannot expire or stop a new job',async()=>{const f=fixture(),savedFetch=globalThis.fetch;try{const wait=deferred();globalThis.fetch=()=>wait.promise;const watching=f.controller.watchResearchJob({id:'old',conversationId:'chat'});f.host.researchActiveJob={id:'new',phase:'running'};wait.resolve(new Response('{}',{status:401}));await watching;assert.equal(f.host.session.expired,false);assert.equal(f.host.researchActiveJob.id,'new');assert.equal(f.host.researchPending,true)}finally{globalThis.fetch=savedFetch;f.close()}});
await test('cancel response cannot change a replacement job to stopping',async()=>{const f=fixture();try{const wait=deferred();f.host.api=()=>wait.promise;f.host.researchActiveJob={id:'old'};const cancelling=f.controller.stopResearchJob();f.host.researchActiveJob={id:'new',phase:'running'};wait.resolve({});await cancelling;assert.equal(f.host.researchActiveJob.phase,'running')}finally{f.close()}});
await test('stream reconnect resumes after last event ID and restores the completed conversation',async()=>{const f=fixture(),savedFetch=globalThis.fetch;try{const paths=[],snapshots=[];f.ports.updateResearchJobView=()=>snapshots.push(f.host.researchActiveJob?.text);globalThis.fetch=async(path,options)=>{paths.push(path);assert.equal(options.headers['X-PKM-User'],'user');return new Response(paths.length===1?'id: 5\r\nevent: snapshot\r\ndata: {"text":"部分回答"}\r\n\r\n':'id: 6\nevent: terminal\ndata: {"status":"complete"}\n\n')};f.host.api=async path=>path.startsWith('/api/research/jobs?')?{job:null}:completed('chat','request');await f.controller.watchResearchJob({id:'job',conversationId:'chat',requestId:'request'});assert.equal(paths.length,2);assert.ok(paths[1].endsWith('after=5'));assert.ok(snapshots.includes('部分回答'));assert.equal(f.host.researchConversation.id,'chat');assert.equal(f.host.researchPending,false);assert.equal(f.host.researchActiveJob,null)}finally{globalThis.fetch=savedFetch;f.close()}});
await test('explicit job retry reuses request ID after an uncertain submit response',async()=>{const f=fixture();try{f.host.researchJobsCapability={owner:'user',epoch:1,enabled:true};const ids=[];f.host.api=async(path,options)=>{assert.equal(path,'/api/research/jobs');ids.push(JSON.parse(options.body).requestId);throw Object.assign(Error('response lost'),{status:503})};await f.controller.aiResearchSearch();await f.controller.aiResearchSearch();assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);assert.equal(f.host.researchQuestion,'question')}finally{f.close()}});

await test('paper uploads wait for the user question and retries preserve the document and original question',async()=>{
 for(const jobs of [true,false]){
  const f=fixture();
  try{
   const text='研究正文'.repeat(17995)+'最终结果为 0.89';
   const document={name:'paper.pdf',text,truncated:true,...(jobs?{id:'paper-id'}:{})};
   const sent=[];
   f.host.researchJobsCapability={owner:'user',epoch:1,enabled:jobs};
   f.host.researchQuestion='   ';
   f.host.api=async(path,options)=>{
    if(path===(jobs?'/api/research/files':'/api/research/file-text'))return document;
    sent.push({path,payload:JSON.parse(options.body)});
    throw Object.assign(Error('temporarily unavailable'),{status:jobs?503:400});
   };
   await f.controller.attachResearchFile({name:document.name,size:350000});
   assert.equal(f.host.researchFile.truncated,true);
   await f.controller.aiResearchSearch();
   assert.equal(sent.length,0);
   const file=f.host.researchFile,question='最后一页报告的指标是什么？';
   f.host.researchQuestion=question;
   await f.controller.aiResearchSearch();
   assert.equal(f.host.researchFile,file);
   assert.equal(f.host.researchQuestion,question);
   await f.controller.aiResearchSearch();
   assert.equal(sent.length,2);
   for(const {path,payload} of sent){
    assert.equal(path,jobs?'/api/research/jobs':'/api/research/chat');
    assert.equal(payload.question,question);
    assert.equal(payload.fileName,document.name);
    assert.equal(payload.attachmentId,document.id);
    assert.equal(payload.context,jobs?undefined:text);
   }
   if(jobs)assert.equal(sent[0].payload.requestId,sent[1].payload.requestId);
  }finally{f.close()}
 }
});
