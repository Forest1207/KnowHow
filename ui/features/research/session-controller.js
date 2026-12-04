import {createEventDecoder} from './event-stream.mjs';
// Session transport and recovery are independent of the view components.
export function createResearchSession(host,ports){
let historySequence=0;
async function pollResearchProgress(epoch,owner,requestId,id){
 const current=()=>host.researchPending&&researchRequestCurrent(epoch,owner,requestId,id);
 if(!current())return;
 const key=JSON.stringify([epoch,owner,requestId,id]);if(host.researchProgressPolls.has(key))return;
 host.researchProgressPolls.add(key);
 try{const result=await host.api('/api/research/conversations/'+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!current())return;if(adoptResearchResult(result,epoch,owner,requestId,id))return;if(result.conversation?.id===id&&result.conversation.pending?.requestId===requestId)host.researchLive=result.conversation.pending.process||null}catch{}
 finally{host.researchProgressPolls.delete(key)}
 if(current()&&(host.route.view==='subscriptions'||host.researchInlineOpen)){
  const live=document.querySelector('#researchThread .research-live');
  if(live&&!live.contains(document.activeElement)){
   const updated=ports.researchLiveView();
   ports.updateLiveProcess(live,updated);
  }
 }
}
function researchRequestCurrent(epoch,owner,requestId,id){
 return researchCurrent(epoch,owner)&&(!host.researchConversation||host.researchConversation.id===id)
  &&(host.researchRetry?.requestId||host.researchConversation?.pending?.requestId)===requestId;
}
function adoptResearchResult(result,epoch,owner,requestId,id){
 if(!researchRequestCurrent(epoch,owner,requestId,id))return false;
 const conversation=result?.conversation,turn=Array.isArray(conversation?.turns)?conversation.turns.find(t=>t?.requestId===requestId):null;
 if(conversation?.id!==id||!Array.isArray(conversation.turns)||conversation.pending||!turn||!['complete','error'].includes(turn.status))return false;
 const retry=host.researchRetry;
 if(turn.status==='error'&&retry&&!host.researchQuestion){host.researchQuestion=retry.rawQuestion??retry.question;host.researchFile=retry.file??null}
 host.researchConversation=conversation;host.researchSetSession(result.session||null);host.researchPlan=result.plan||result.session?.plan||null;
 host.researchHistory=[{id,title:conversation.title,updatedAt:conversation.updatedAt},...host.researchHistory.filter(c=>c.id!==id)];
 // Recovery can finish while an attachment upload/provider change is pending.
 // Only release the original research send's lock, never that unrelated work.
 if(host.researchStage==='responding'){host.researchPending=false;host.researchStage=''}
 host.researchLive=null;host.researchRetry=null;host.researchUncertainId='';host.researchError='';host.researchMode='auto';host.researchScrollToEnd=true;
 host.stopResearchObservation();host.rememberResearchConversation();host.researchRefresh();return true;
}
function startResearchObservation(epoch,owner,requestId,id){
 if(!researchRequestCurrent(epoch,owner,requestId,id))return;
 if(host.researchObserver?.epoch===epoch&&host.researchObserver.owner===owner&&host.researchObserver.requestId===requestId&&host.researchObserver.id===id)return;
 host.stopResearchObservation();
 const observer={epoch,owner,requestId,id,deadline:Date.now()+host.RESEARCH_OBSERVE_MS,attempts:0,timer:null};host.researchObserver=observer;
 observer.timer=setTimeout(()=>void observeResearchResult(observer),0);
}
async function observeResearchResult(observer){
 const {epoch,owner,requestId,id}=observer;
 const current=()=>host.researchObserver===observer&&researchRequestCurrent(epoch,owner,requestId,id);
 if(!current()){if(host.researchObserver===observer)host.stopResearchObservation();return}
 const paused=()=>{if(current()){host.stopResearchObservation();host.researchError='恢复已暂停';host.researchRefresh()}};
 if(Date.now()>=observer.deadline){paused();return}
 const options=()=>({cache:'no-store',signal:AbortSignal.timeout(Math.max(1,Math.min(15000,observer.deadline-Date.now())))});
 try{
  // A fresh revision is required for every recovery attempt. These reads never
  // dispatch a search/model call, even when the original HTTP request was lost.
  let result=await host.api('/api/research/conversations/'+encodeURIComponent(id),options());
  if(!current())return;if(Date.now()>=observer.deadline){paused();return}
  if(adoptResearchResult(result,epoch,owner,requestId,id))return;
  const conversation=result.conversation;
  if(conversation?.id!==id||!Array.isArray(conversation.turns)||conversation.pending?.requestId!==requestId){host.stopResearchObservation();host.researchError='对话状态已变化，请刷新结果';host.researchRefresh();return}
  host.researchConversation=conversation;host.researchLive=conversation.pending.process||null;host.rememberResearchConversation();
  if(!host.researchPending&&researchPendingIsStale()){
   result=await host.api('/api/research/conversations/'+encodeURIComponent(id)+'/recover',{...options(),method:'POST',body:JSON.stringify({revision:conversation.revision,requestId})});
   if(!current())return;if(Date.now()>=observer.deadline){paused();return}
   if(adoptResearchResult(result,epoch,owner,requestId,id))return;
   if(result.conversation?.id===id&&result.conversation.pending?.requestId===requestId){host.researchConversation=result.conversation;host.researchLive=result.conversation.pending.process||null}
  }
  host.researchError='';host.researchRefresh();
 }catch{
  // A lost/contended recovery response is safe to observe again. Its next step
  // is another conversation GET, never another /chat or sidecar submission.
 }finally{
  if(current()){
   if(Date.now()>=observer.deadline)paused();
   else{const delay=Math.min(15000,3000*2**Math.min(observer.attempts++,3));observer.timer=setTimeout(()=>void observeResearchResult(observer),Math.min(delay,observer.deadline-Date.now()))}
  }
  else if(host.researchObserver===observer)host.stopResearchObservation();
 }
}
function researchCurrent(epoch,owner){return epoch===host.researchEpoch&&!host.session.expired&&owner===host.session.user?.id}
function researchJobsEnabled(){return host.researchJobsCapability?.owner===host.session.user?.id&&host.researchJobsCapability?.epoch===host.session.epoch&&host.researchJobsCapability?.enabled===true}
async function watchResearchJob(job){
 host.researchJobController?.abort();const controller=new AbortController();host.researchJobController=controller;host.researchActiveJob={...job};const owner=host.session.user?.id,epoch=host.researchEpoch,sessionEpoch=host.session.epoch;const current=()=>!controller.signal.aborted&&host.session.epoch===sessionEpoch&&researchCurrent(epoch,owner)&&host.researchActiveJob?.id===job.id;let cursor=0,delay=1000;
 host.researchPending=true;host.researchStage='responding';host.researchRefresh();
 while(current())try{
  const response=await fetch('/api/research/jobs/'+job.id+'/events?after='+cursor,{credentials:'same-origin',headers:{'X-PKM-User':owner},signal:controller.signal});
  if(!current()){await response.body?.cancel().catch(()=>{});return}if(response.status===401){host.expireSession();return}if(response.status===403||response.status===404){host.researchPending=false;host.researchStage='';host.researchError='生成任务已不可用，请刷新会话';host.stopResearchJobObservation();host.researchRefresh();return}if(!response.ok)throw Error('暂时无法连接生成任务');
  const reader=response.body.getReader(),decoder=createEventDecoder();let finished=false;
  const accept=events=>{for(const event of events){if(!current())return;const value=JSON.parse(event.data),eventId=Number(event.id);if(Number.isSafeInteger(eventId)&&eventId>=0){if(cursor>0&&eventId<=cursor)continue;cursor=eventId}
   if(event.type==='snapshot'){host.researchActiveJob.text=value.text||'';if(value.phase)host.researchActiveJob.phase=value.phase;ports.updateResearchJobView()}
   if(event.type==='stage'){host.researchActiveJob.phase=value.phase;host.researchActiveJob.text='';ports.updateResearchJobView()}
   if(event.type==='terminal'){finished=true;return}
  }};
  try{while(current()){const chunk=await reader.read();if(!current())break;if(chunk.done){accept(decoder.finish());break}accept(decoder.push(chunk.value));if(finished)break}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}

  if(finished&&current()){host.researchPending=false;host.researchStage='';host.researchJobController=null;host.researchActiveJob=null;host.researchRetry=null;await restoreResearchConversation(job.conversationId);return}await new Promise(r=>setTimeout(r,750));delay=1000;
 }catch(error){if(!current())return;host.researchActiveJob.phase='连接中断，正在续接…';ports.updateResearchJobView();await new Promise(r=>setTimeout(r,delay));delay=Math.min(delay*2,10000)}
}
async function restoreResearchJob(id,epoch,owner){try{const result=await host.api('/api/research/jobs?conversationId='+encodeURIComponent(id),{cache:'no-store'});if(!researchCurrent(epoch,owner)||host.researchConversation?.id!==id)return false;if(result.job&&['queued','running','stopping'].includes(result.job.status)){host.researchRetry={requestId:result.job.requestId,question:host.researchConversation.pending?.question||result.job.question||''};void watchResearchJob(result.job);return true}return false}catch(error){if(researchCurrent(epoch,owner))host.researchError=error.message;return false}}
async function stopResearchJob(){const job=host.researchActiveJob,epoch=host.researchEpoch,owner=host.session.user?.id;if(!job)return;try{await host.api('/api/research/jobs/'+job.id+'/cancel',{method:'POST',body:'{}'});if(researchCurrent(epoch,owner)&&host.researchActiveJob?.id===job.id){host.researchActiveJob.phase='正在停止';ports.updateResearchJobView()}}catch(error){if(researchCurrent(epoch,owner)&&host.researchActiveJob?.id===job.id)host.notify(error.message,true)}}
async function researchHistorySearch(append=false){
 const sequence=++historySequence,epoch=host.researchEpoch,owner=host.session.user?.id,sessionEpoch=host.session.epoch,query=host.researchHistoryQuery,project=host.researchHistoryProject;
 const current=()=>sequence===historySequence&&host.session.epoch===sessionEpoch&&researchCurrent(epoch,owner)&&query===host.researchHistoryQuery&&project===host.researchHistoryProject;
 let result;try{result=await host.api('/api/research/conversations?q='+encodeURIComponent(query)+'&project='+encodeURIComponent(project)+'&offset='+(append?host.researchHistoryNext||0:0))}catch(error){if(current())throw error;return}
 if(!current())return;
 if(!Array.isArray(result.conversations))throw Error('对话列表响应不完整');
 host.researchHistory=append?[...host.researchHistory,...result.conversations.filter(row=>!host.researchHistory.some(existing=>existing.id===row.id))]:result.conversations;host.researchHistoryNext=result.nextOffset;
 const focused=document.activeElement?.id==='researchHistoryQuery',caret=document.activeElement?.selectionStart;ports.renderResearchSidebar();
 if(focused){const input=host.$('#researchHistoryQuery');input?.focus();if(typeof caret==='number')input?.setSelectionRange(caret,caret)}
}
async function loadResearchHistory(restore=false){
 if(host.researchLoading||host.researchPending||host.session.expired)return;
 const sequence=++historySequence,epoch=host.researchEpoch,owner=host.session.user?.id,sessionEpoch=host.session.epoch,current=()=>host.session.epoch===sessionEpoch&&researchCurrent(epoch,owner);
 host.researchLoading=true;host.researchRefresh();let saved='';
 try{
  const result=await host.api('/api/research/conversations',{cache:'no-store'});if(!current()||sequence!==historySequence)return;
  if(!Array.isArray(result.conversations))throw Error('对话列表响应不完整');host.researchHistory=result.conversations;
  if(restore&&!host.researchConversation){try{saved=localStorage.getItem(host.researchStorageKey())||''}catch{}}
 }catch(error){if(current()&&sequence===historySequence)host.researchError='读取历史失败：'+error.message}
 finally{if(current()){host.researchLoading=false;host.researchRefresh()}}
 if(saved&&current()&&sequence===historySequence&&(host.route.view==='subscriptions'||host.researchInlineOpen))await restoreResearchConversation(saved);
}
async function restoreResearchConversation(id){
 if(host.researchNavigationBlocked()||host.session.expired)return;
 if(host.researchStage==='responding'&&id===(host.researchConversation?.id||'chat-'+host.researchRetry?.requestId))return;
 host.leaveCurrentResearch();
 host.stopResearchObservation();const epoch=++host.researchEpoch,owner=host.session.user?.id,keepDraft=id===host.researchUncertainId||id===host.researchConversation?.id;
 host.researchLoading=true;host.researchError='';host.researchRefresh();let restored=false;
 try{
  let result;
  try{result=await host.api('/api/research/conversations/'+encodeURIComponent(id),{cache:'no-store'})}
  catch(error){
   const send=host.researchSends.get(id);
   if(error.status!==404||!send)throw error;
   result=await send;
  }
  if(!researchCurrent(epoch,owner))return;if(result.conversation?.id!==id||!Array.isArray(result.conversation.turns))throw Error('对话响应不完整');
  if(!keepDraft){host.researchQuestion=host.researchComposerDrafts.get(id)||'';host.researchFile=null;host.researchAnswerStyle='auto';host.researchFocus.clear()}
  host.researchConversation=result.conversation;host.researchMode='auto';host.researchSetSession(result.session||null);host.researchPlan=result.session?.plan||null;host.researchScrollToEnd=true;
  const retry=host.researchRetry,recovered=retry&&result.conversation.turns.find(t=>t.requestId===retry.requestId);
  if(recovered?.status==='error'&&!host.researchQuestion){host.researchQuestion=retry.rawQuestion??retry.question;host.researchFile=retry.file??null}
  if(retry?.requestId!==result.conversation.pending?.requestId)host.researchRetry=null;
  host.researchUncertainId='';host.rememberResearchConversation();restored=true;
 }catch(error){if(researchCurrent(epoch,owner)){host.researchError='无法恢复对话：'+error.message+'。可新建对话继续。';if(error.status===404){host.researchUncertainId='';host.researchRetry=null;if(host.researchConversation?.id===id){host.researchConversation=null;host.researchSetSession(null);host.researchPlan=null}host.rememberResearchConversation()}}}
 finally{if(researchCurrent(epoch,owner)){host.researchLoading=false;if(restored)void restoreResearchJob(id,epoch,owner);host.researchRefresh()}}
}
function researchPendingIsStale(){const pending=host.researchConversation?.pending;if(/^[a-f0-9]{64}$/.test(pending?.process?.search?.agentJob?.jobId||''))return true;const started=pending?.startedAt;const time=typeof started==='number'?started:Date.parse(started);return Number.isFinite(time)&&Date.now()-time>=host.RESEARCH_PENDING_TTL_MS}
async function recoverResearchPending(){
 if(host.researchPending||host.researchLoading||host.researchObserver||host.session.expired||!researchPendingIsStale())return;
 const epoch=host.researchEpoch,owner=host.session.user?.id,conversation=host.researchConversation,requestId=conversation.pending.requestId,id=conversation.id;
 host.researchLoading=true;host.researchError='';host.researchRefresh();let waiting=false;
 try{
  const result=await host.api('/api/research/conversations/'+encodeURIComponent(id)+'/recover',{method:'POST',signal:AbortSignal.timeout(20000),body:JSON.stringify({revision:conversation.revision,requestId})});
  if(!researchRequestCurrent(epoch,owner,requestId,id))return;
  if(adoptResearchResult(result,epoch,owner,requestId,id))return;
  if(result.conversation?.id!==id||!Array.isArray(result.conversation.turns)||result.conversation.pending?.requestId!==requestId)throw Error('恢复响应不完整，请重新读取对话确认');
  host.researchConversation=result.conversation;host.researchLive=result.conversation.pending.process||null;host.researchUncertainId='';host.rememberResearchConversation();waiting=true;
 }catch(error){if(researchRequestCurrent(epoch,owner,requestId,id)){host.researchError='恢复结果尚未确认：'+error.message+' 请重新读取对话。';waiting=true}}
 finally{if(researchCurrent(epoch,owner)){host.researchLoading=false;if(waiting)startResearchObservation(epoch,owner,requestId,id);host.researchRefresh()}}
}
async function loadResearchProviders(){const n=++host.researchProviderLoad,epoch=host.researchEpoch,owner=host.session.user?.id;host.researchProviderLoading=true;try{const config=await host.readProviderConfig();if(n!==host.researchProviderLoad||!researchCurrent(epoch,owner))return;host.researchProviders=config.secureStorage?config.providers:[]}catch{if(n===host.researchProviderLoad&&researchCurrent(epoch,owner))host.researchProviders=[]}finally{if(n===host.researchProviderLoad){host.researchProviderLoading=false;host.researchRefresh()}}}
async function switchResearchProvider(p){host.researchMenu='';if(p.active||host.researchPending||host.researchLoading){host.researchRefresh();return}const epoch=host.researchEpoch,owner=host.session.user?.id;host.researchPending=true;host.researchRefresh();try{await host.api('/api/providers/activate',{method:'POST',body:JSON.stringify({id:p.id})});if(!researchCurrent(epoch,owner))return;host.researchProviders=null;await loadResearchProviders()}catch(e){if(researchCurrent(epoch,owner))host.notify(e.message,true)}finally{if(researchCurrent(epoch,owner)){host.researchPending=false;host.researchRefresh()}}}
async function attachResearchFile(file){if(host.researchPending||host.researchLoading||host.session.expired)return;if(file.size>20*1024*1024){host.notify('文件超过 20 MB',true);return}const epoch=host.researchEpoch,owner=host.session.user?.id;host.researchPending=true;host.researchStage='reading';host.researchRefresh();try{const result=await host.api(researchJobsEnabled()?'/api/research/files':'/api/research/file-text',{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':'application/octet-stream'}});if(!researchCurrent(epoch,owner))return;if(!result?.text)throw Error('文件中没有可提取的文字');host.researchFile={id:result.id,name:result.name||file.name,text:result.text}}catch(e){if(researchCurrent(epoch,owner))host.notify(e.message,true)}finally{if(researchCurrent(epoch,owner)){host.researchPending=false;host.researchStage='';host.researchRefresh()}}}
async function aiResearchSearch(){
 if(!researchJobsEnabled())return legacyResearchSearch();
 if(host.researchPending||host.researchLoading||host.session.expired)return;
 const file=host.researchFile,question=host.researchQuestion.trim()||(file?'请介绍附件中的研究问题。':'');if(!question)return;
 const provider=host.researchProviders?.find(p=>p.active&&p.hasKey);if(!provider){host.researchError='请先选择模型';host.researchRefresh();return}
 const epoch=host.researchEpoch,owner=host.session.user.id,payload={...host.projectRequest(),question,mode:host.researchMode,answerStyle:host.researchAnswerStyle,candidateIds:[...host.researchFocus].slice(0,8),confirmed:true,...host.providerSnapshot(provider),...(host.researchConversation?{conversationId:host.researchConversation.id,revision:host.researchConversation.revision}:{}),...(file?{attachmentId:file.id,context:file.text,fileName:file.name}:{})};
 const fingerprint=JSON.stringify(payload),requestId=host.researchRetry?.fingerprint===fingerprint?host.researchRetry.requestId:crypto.randomUUID();host.researchRetry={fingerprint,requestId,question,rawQuestion:question,file};
 host.stopResearchObservation();host.researchPending=true;host.researchStage='responding';host.researchError='';host.researchScrollToEnd=true;host.researchRefresh();
 try{const result=await host.api('/api/research/jobs',{method:'POST',body:JSON.stringify({...payload,requestId})});if(!researchCurrent(epoch,owner))return;host.researchConversation=result.conversation;host.researchQuestion='';host.researchFile=null;host.researchHistory=[{id:result.conversation.id,title:result.conversation.title},...host.researchHistory.filter(c=>c.id!==result.conversation.id)];host.rememberResearchConversation();void watchResearchJob(result.job)}catch(e){if(researchCurrent(epoch,owner)){host.researchPending=false;host.researchStage='';host.researchError=e.message;host.researchRefresh()}}
}
async function legacyResearchSearch(){if(host.researchPending||host.researchLoading||host.workspace.busy||host.session.expired)return;if(!host.researchQuestion.trim()&&!host.researchFile){host.researchError='请先输入消息';host.researchRefresh();return}if(host.researchUncertainId){host.researchError='请先刷新本轮结果';host.researchRefresh();return}if(host.researchConversation?.pending){host.researchError='上一条消息仍在处理';host.researchRefresh();return}
 const epoch=host.researchEpoch,owner=host.session.user?.id,file=host.researchFile,question=host.researchQuestion.trim()||(file?'请介绍附件中的研究问题，并建议相关文献方向。':'');const provider=host.researchProviders?.find(p=>p.active&&p.hasKey);if(!provider){host.researchError='请先选择模型';host.researchRefresh();return}
 const payload={...host.projectRequest(),question,mode:host.researchMode,answerStyle:host.researchAnswerStyle,candidateIds:[...host.researchFocus].slice(0,8),confirmed:true,...host.providerSnapshot(provider),...(host.researchConversation?{conversationId:host.researchConversation.id,revision:host.researchConversation.revision}:{}),...(file?{context:file.text,fileName:file.name}:{})};const fingerprint=JSON.stringify(payload);const requestId=host.researchRetry?.fingerprint===fingerprint?host.researchRetry.requestId:crypto.randomUUID();host.researchRetry={fingerprint,requestId,question,rawQuestion:host.researchQuestion.trim(),file};try{localStorage.setItem(host.researchStorageKey(),host.researchConversation?.id||'chat-'+requestId)}catch{}host.stopResearchObservation();host.researchQuestion='';host.researchFile=null;
 const sendingId=host.researchConversation?.id||'chat-'+requestId;
 host.researchComposerDrafts.delete(sendingId);
 if(!host.researchHistory.some(row=>row.id===sendingId))host.researchHistory.unshift({id:sendingId,title:question.slice(0,80)});
 host.researchPending=true;host.researchError='';host.researchStage='responding';host.researchMenu='';host.researchScrollToEnd=true;host.researchLive=null;host.researchLiveStarted=Date.now();host.researchRefresh();
 const liveId=host.researchConversation?.id||'chat-'+requestId,liveTimer=setInterval(()=>{if(!host.researchPending||!researchRequestCurrent(epoch,owner,requestId,liveId)){clearInterval(liveTimer);return}void pollResearchProgress(epoch,owner,requestId,liveId)},2500);
 let knownFailure=false,pendingSend;
 try{
  pendingSend=host.api('/api/research/chat',{method:'POST',body:JSON.stringify({...payload,requestId})});
  host.researchSends.set(liveId,pendingSend);
  const result=await pendingSend;
  if(!researchRequestCurrent(epoch,owner,requestId,liveId))return;
  if(!adoptResearchResult(result,epoch,owner,requestId,liveId))throw Error('对话响应不完整，请重新读取后再发送');
 }catch(error){if(researchRequestCurrent(epoch,owner,requestId,liveId)){if(!error.status||error.status>=500||[408,409].includes(error.status)){host.researchUncertainId=liveId;host.rememberResearchConversation();host.researchError='连接中断，正在恢复结果…'}else{knownFailure=true;host.researchError=error.message}}}
 finally{
  clearInterval(liveTimer);
  if(host.researchSends.get(liveId)===pendingSend)host.researchSends.delete(liveId);
  // A polling response may already have completed this turn and enabled the
  // next one. The older POST must not clear that newer turn's state or timer.
  if(researchRequestCurrent(epoch,owner,requestId,liveId)){
   host.researchLive=null;host.researchPending=false;host.researchStage='';host.researchScrollToEnd=true;
   if(knownFailure){if(!host.researchQuestion){host.researchQuestion=question;host.researchFile=file}host.researchRetry=null}else if(host.researchUncertainId===liveId)startResearchObservation(epoch,owner,requestId,liveId);
   host.researchRefresh();
  }
 }
}
return {pollResearchProgress,researchRequestCurrent,adoptResearchResult,startResearchObservation,observeResearchResult,researchCurrent,researchJobsEnabled,watchResearchJob,restoreResearchJob,stopResearchJob,researchHistorySearch,loadResearchHistory,restoreResearchConversation,researchPendingIsStale,recoverResearchPending,loadResearchProviders,switchResearchProvider,attachResearchFile,aiResearchSearch,legacyResearchSearch};
}
