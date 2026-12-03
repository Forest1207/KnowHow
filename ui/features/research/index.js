// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
function researchProcessState(value,live=false){
 if(['complete','completed','ok','success','empty'].includes(value))return 'done';
 if(['error','failed','fail','unavailable'].includes(value))return 'failed';
 if(value==='cancelled')return 'cancelled';
 if(['partial','truncated','unsure'].includes(value))return 'partial';
 if(value==='running')return live?'running':'unknown';
 if(value==='submitting')return live?'waiting':'unknown';
 return 'unknown';
}
function researchProcessSteps(process,live=false){
 const steps=[],p=process?.version===1?process:null;if(!p)return steps;
 const object=value=>value&&typeof value==='object'&&!Array.isArray(value),count=value=>Number.isSafeInteger(value)&&value>=0;
 const running=live&&p.status==='running'&&!['unknown','failed','cancelled'].includes(p.search?.agentJob?.status),state=value=>researchProcessState(value,running),sourceName=value=>host.researchSourceNames[value]||'文献来源';
 const calls=Array.isArray(p.modelCalls)?p.modelCalls:[];
 const modelRow=(call,index)=>{if(!object(call)||!['response','synthesis'].includes(call.stage))return;
  steps.push({key:'model-'+index,label:call.stage==='synthesis'?'整理检索结果':'模型响应',state:state(call.status),
   summary:[typeof call.model==='string'?call.model:'',Number.isFinite(call.durationMs)&&call.durationMs>=0?(call.durationMs/1000).toFixed(1)+' 秒':''].filter(Boolean).join(' · ')});
 };
 calls.forEach((call,index)=>{if(call?.stage!=='synthesis')modelRow(call,index)});
 const search=object(p.search)?p.search:null;
 if(search){
  const plan=object(search.plan)?search.plan:{},sources=(Array.isArray(search.sources)?search.sources:[]).filter(object);
  const row={key:'search',label:'文献检索',state:state(search.status),summary:count(search.availablePapers)?search.availablePapers+' 篇可用结果':'',
   question:typeof search.question==='string'?search.question:'',queries:[],sources:[]};
  for(const source of Array.isArray(plan.sources)?plan.sources:[]){const query=plan.queries?.[source];if(Object.hasOwn(host.researchSourceNames,source)&&typeof query==='string'&&query.trim())row.queries.push({name:sourceName(source),query})}
  for(const source of sources){
   const label=['error','failed','unavailable'].includes(source.status)?'未完成':source.status==='partial'?'部分查询未完成':source.truncated?'部分结果':source.status==='empty'||(['ok','complete'].includes(source.status)&&source.retrieved===0)?'查询完成，无结果':['complete','ok'].includes(source.status)?'已返回':'结果未确认';
   row.sources.push({name:(source.engine==='agent'?'扩展检索 · ':'内置检索 · ')+sourceName(source.source),status:label,
    count:count(source.retrieved)?source.retrieved:null,query:typeof source.query==='string'?source.query:'',error:typeof source.error==='string'?source.error:'',httpStatus:Number.isInteger(source.httpStatus)&&source.httpStatus>=100&&source.httpStatus<=599?source.httpStatus:null});
  }
  steps.push(row);
  const job=object(search.agentJob)?search.agentJob:null,agent=object(search.agent)?search.agent:null;
  if(job||agent?.method||search.stage==='agent'||sources.some(source=>source.engine==='agent')){
   const progress=job?.progress,labels={planning:'制定文献研究计划',researching:'查找文献并阅读证据',reviewing:'核对证据与引用',supplementing:'补充查找缺失证据',complete:'等待研究结果返回'};
   const valid=progress?.version===1&&Object.hasOwn(labels,progress.stage)&&[1,2].includes(progress.round)&&['sequence','completedObjectives','totalObjectives','papersRead'].every(key=>count(progress[key]))&&progress.completedObjectives<=progress.totalObjectives;
   const terminal=['completed','failed','cancelled','unknown'].includes(job?.status);
   let label=!terminal&&valid?labels[progress.stage]:'扩展检索并阅读文献';
   if(job?.status==='unknown')label='原检索任务状态未确认';
   if(job?.status==='failed')label='文献研究未完成';
   if(job?.status==='cancelled')label='文献研究已取消';
   const summary=[];if(job?.status==='completed')summary.push('任务已返回');
   if(valid){summary.push('第 '+progress.round+' 轮');if(progress.papersRead>0)summary.push('已读取 '+progress.papersRead+' 篇材料');if(progress.totalObjectives>0)summary.push('证据覆盖 '+progress.completedObjectives+'/'+progress.totalObjectives+' 个目标')}
   if(job?.status==='unknown')summary.push('可恢复查看原任务结果');
   const tools=[],names={paper_search:'检索文献',read_papers:'读取文献材料',citation_search:'查找引用文献',gather_evidence:'提取证据',gen_answer:'生成回答',reset:'重置研究上下文',complete:'结束研究任务'};
   for(const group of Array.isArray(agent?.toolHistory)?agent.toolHistory:[])for(const name of Array.isArray(group)?group:[])if(typeof name==='string'&&Object.hasOwn(names,name)){const existing=tools.find(tool=>tool.name===name);if(existing)existing.count++;else tools.push({name,label:names[name],count:1})}
   const agentState=job?.status==='completed'&&agent?.status?state(agent.status):job?state(job.status):agent?.status?state(agent.status):running&&search.stage==='agent'?'running':'unknown';
   steps.push({key:'agent',label,state:agentState,summary:summary.join(' · '),tools});
  }
 }
 if(object(p.web)){const rows=(Array.isArray(p.web.sources)?p.web.sources:[]).filter(object);steps.push({key:'search-web',label:'网页检索',state:p.web.status==='unavailable'?'failed':state(p.web.status),sources:rows.map(source=>({name:String(source.source||'网页'),status:source.status==='ok'?'已返回':source.status==='empty'?'没有返回条目':'未完成',count:count(source.count)?source.count:null}))})}
 const evidence=p.evidence;if(object(evidence)&&count(evidence.providedPapers)&&evidence.providedPapers>0)steps.push({key:'evidence',label:'本轮材料',state:'recorded',summary:
  [evidence.providedPapers+' 篇文献',count(evidence.fullText)&&evidence.fullText>0?evidence.fullText+' 篇附原文':'',count(evidence.abstracts)?evidence.abstracts+' 篇摘要':'',count(evidence.metadataOnly)?evidence.metadataOnly+' 篇书目信息':''].filter(Boolean).join(' · ')});
 if(p.attachmentExcerpt===true)steps.push({key:'attachment',label:'附件材料',state:'recorded',summary:'提取的文字摘录'});
 calls.forEach((call,index)=>{if(call?.stage==='synthesis')modelRow(call,index)});
 if(count(p.citationCount)&&p.citationCount>0)steps.push({key:'citations',label:'关联来源',state:'done',summary:p.citationCount+' 个引用已关联到本轮'+(p.web?'网页来源':'文献')});
 if(typeof p.error==='string'&&p.error)steps.push({key:'error',label:'未完成原因',state:p.status==='unknown'||p.status==='interrupted'?'unknown':'failed',summary:p.error});
 return steps;
}
function researchProcessQueries(queries){
 const rows=(Array.isArray(queries)?queries:[]).filter(row=>row&&typeof row.name==='string'&&typeof row.query==='string'&&row.query.trim());if(!rows.length)return null;
 const detail=host.el('details','research-source-step');detail.append(host.el('summary','','查询计划'));
 for(const query of rows)detail.append(host.el('div','',query.name),host.el('p','research-source-query',query.query));return detail;
}
function researchProcessList(steps,citations=[]){
 const list=host.el('ol','research-process-list'),statuses={running:'进行中',waiting:'等待回执',done:'已完成',failed:'未完成',cancelled:'已取消',partial:'部分完成',unknown:'结果未确认'};
 const row=(label,text)=>{const item=host.el('li');item.append(host.el('strong','',label));if(text)item.append(host.el('p','',text));list.append(item);return item};
 for(const step of steps){
  const status=['model-','search','agent'].some(key=>step.key.startsWith(key))?statuses[step.state]||'':'';
  const item=row(step.label,[status,step.summary].filter(Boolean).join(' · '));
  const queries=researchProcessQueries(step.queries);if(queries)item.append(queries);
  if(step.question)row('检索问题',step.question);
  if(step.sources?.length){const sources=row('各来源结果','');for(const source of step.sources){const detail=host.el('details','research-source-step');detail.append(host.el('summary','',source.name+' · '+source.status+(source.count!==null?' · '+source.count+' 条记录':'')));if(source.query)detail.append(host.el('p','research-source-query',source.query));if(source.error)detail.append(host.el('p','research-source-error',source.error+(source.httpStatus!==null?' · HTTP '+source.httpStatus:'')));sources.append(detail)}}
  if(step.tools?.length){const detail=host.el('details','research-source-step');detail.append(host.el('summary','','工具调用记录'));const tools=host.el('ul','research-process-tools');for(const tool of step.tools)tools.append(host.el('li','',tool.label+'（'+tool.name+'） · '+tool.count+' 次记录'));detail.append(tools);item.append(detail)}
  if(step.key==='citations'){const sources=(Array.isArray(citations)?citations:[]).filter(c=>c&&typeof c.title==='string'&&typeof c.url==='string'&&host.safeURL(c.url));if(sources.length){const detail=host.el('details','research-source-step');detail.append(host.el('summary','','查看关联来源'));const links=host.el('ul','research-process-links');for(const source of sources){const entry=host.el('li');entry.append(host.webLink(source.title,source.url));links.append(entry)}detail.append(links);item.append(detail)}}
 }
 return list;
}
function researchProcessLiveList(steps){
 const list=host.el('ol','research-live-list'),active=steps.findLastIndex(step=>step.state==='running');
 const labels={done:'已完成',failed:'未完成',cancelled:'已取消',partial:'部分完成',unknown:'结果未确认',waiting:'等待回执'};
 if(!steps.length)steps=[{label:'等待处理回执…',state:'waiting',summary:''}];
 steps.forEach((step,index)=>{
  const state=step.state==='running'&&index!==active?'waiting':step.state,item=host.el('li','research-live-step is-'+state),mark=host.el('span','research-live-mark',state==='done'?'✓':['failed','partial','cancelled'].includes(state)?'!':state==='unknown'?'?':'');mark.setAttribute('aria-hidden','true');
  const copy=host.el('div','research-live-copy');copy.append(host.el('span','',step.label+(labels[step.state]&&step.key?' · '+labels[step.state]:'')));
  if(step.summary)copy.append(host.el('small','',step.summary));
  const queries=researchProcessQueries(step.queries);if(queries)copy.append(queries);
  if(step.sources?.length)copy.append(host.el('small','',step.sources.map(source=>source.name+' · '+source.status+(source.count!==null?' '+source.count+' 条记录':'')).join('；')));
  item.append(mark,copy);list.append(item);
 });return list;
}
function researchProcessPanel(process,{live=false,citations=[],key=''}={}){
 const p=process?.version===1?process:null;if(!p&&!live)return null;
 const labels={running:'进行中',complete:'已完成',empty:'查询完成，无可用结果',partial:'部分完成',failed:'检索未完成',error:'未完成',interrupted:'已中断，结果未确认',unknown:'结果未确认',cancelled:'已取消'};
 const jobStatus=p?.search?.agentJob?.status,status=jobStatus==='unknown'?'结果未确认':jobStatus==='failed'?'检索未完成':jobStatus==='cancelled'?'已取消':p?labels[p.status]||'状态未确认':'等待回执';
 const seconds=live&&host.researchLiveStarted>0?Math.max(0,Math.round((Date.now()-host.researchLiveStarted)/1000)):null;
 const duration=seconds!==null?'已用 '+seconds+' 秒':Number.isFinite(p?.durationMs)&&p.durationMs>=0?(p.durationMs/1000).toFixed(1)+' 秒':'';
 const box=researchStep('',live);box.classList.add('research-process-panel',live?'research-live':'research-process');
 const head=box.querySelector('summary');
 if(live){head.classList.add('research-live-head');const state=host.el('span','',status==='进行中'?'处理中':status);state.setAttribute('role','status');state.setAttribute('aria-live','polite');state.setAttribute('aria-atomic','true');head.append(state);if(duration)head.append(host.el('span','',' · '+duration))}
 else head.textContent='处理过程 · '+status+(duration?' · '+duration:'');
 const steps=researchProcessSteps(p,live);
 if(live)box.append(researchProcessLiveList(steps));
 else{const body=host.el('div','research-step-body');if(steps.length)body.append(researchProcessList(steps,citations));else body.append(host.el('p','','暂无可展示的过程记录。'));box.append(body)}
 if(key){box.dataset.researchKey=key;head.id='research-process-'+key;box.querySelectorAll('details').forEach((detail,index)=>{detail.dataset.researchKey=key+':'+index;detail.querySelector('summary').id='research-process-'+key+':'+index})}
 return box;
}
function researchLiveView(){return researchProcessPanel(host.researchLive,{live:true,key:'live:'+(host.researchRetry?.requestId||host.researchLiveStarted)})}
async function pollResearchProgress(epoch,owner,requestId,id){
 const current=()=>host.researchPending&&researchRequestCurrent(epoch,owner,requestId,id);
 if(!current())return;
 const key=JSON.stringify([epoch,owner,requestId,id]);if(host.researchProgressPolls.has(key))return;
 host.researchProgressPolls.add(key);
 try{const result=await host.api('/api/research/conversations/'+encodeURIComponent(id),{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!current())return;if(adoptResearchResult(result,epoch,owner,requestId,id))return;if(result.conversation?.id===id&&result.conversation.pending?.requestId===requestId)host.researchLive=result.conversation.pending.process||null}catch{}
 finally{host.researchProgressPolls.delete(key)}
 if(current()&&host.route.view==='subscriptions'){
  const live=document.querySelector('#researchThread .research-live');
  if(live&&!live.contains(document.activeElement)){
   const updated=researchLiveView();
   updated.open=live.open;
   live.replaceWith(updated);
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
function researchBulbIcon(){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','research-followups-icon');svg.setAttribute('aria-hidden','true');const path=document.createElementNS(ns,'path');path.setAttribute('d','M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z');svg.append(path);return svg}
function researchCurrent(epoch,owner){return epoch===host.researchEpoch&&!host.session.expired&&owner===host.session.user?.id}
function researchJobsEnabled(){return host.researchJobsCapability?.owner===host.session.user?.id&&host.researchJobsCapability?.epoch===host.session.epoch&&host.researchJobsCapability?.enabled===true}
function researchJobView(){const box=host.el('section','research-stream');box.append(host.el('p','research-status',host.researchActiveJob?.phase||'等待生成'));const text=host.el('div','research-answer-text research-stream-text',host.researchActiveJob?.text||'');text.id='researchStreamingText';box.append(text,host.el('p','hint','生成中'));const jump=host.btn('回到最新',()=>{const s=host.$('#researchScroll');if(s)s.scrollTop=s.scrollHeight},'text-btn');box.append(jump);return box}
function updateResearchJobView(){const text=host.$('#researchStreamingText'),scroll=host.$('#researchScroll'),follow=scroll&&scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<100;if(text)text.textContent=host.researchActiveJob?.text||'';const label=host.$('.research-stream .research-status');if(label)label.textContent=host.researchActiveJob?.phase||'正在生成';if(follow)scroll.scrollTop=scroll.scrollHeight}
async function watchResearchJob(job){
 host.researchJobController?.abort();const controller=new AbortController();host.researchJobController=controller;host.researchActiveJob={...job};const owner=host.session.user?.id,epoch=host.researchEpoch;const current=()=>!controller.signal.aborted&&researchCurrent(epoch,owner)&&host.researchActiveJob?.id===job.id;let cursor=0,delay=1000;
 host.researchPending=true;host.researchStage='responding';host.researchRefresh();
 while(current())try{
  const response=await fetch('/api/research/jobs/'+job.id+'/events?after='+cursor,{credentials:'same-origin',headers:{'X-PKM-User':owner},signal:controller.signal});
  if(response.status===401){host.expireSession();return}if(response.status===403||response.status===404){host.researchPending=false;host.researchStage='';host.researchError='生成任务已不可用，请刷新会话';host.stopResearchJobObservation();host.researchRefresh();return}if(!response.ok)throw Error('暂时无法连接生成任务');
  const reader=response.body.getReader(),decoder=new TextDecoder();let pending='',finished=false;
  try{while(current()){const r=await reader.read();if(r.done)break;pending+=decoder.decode(r.value,{stream:true});let cut;while((cut=pending.indexOf('\n\n'))>=0){const block=pending.slice(0,cut);pending=pending.slice(cut+2);const lines=block.split('\n'),type=lines.find(l=>l.startsWith('event:'))?.slice(6).trim(),data=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n');if(!data)continue;const v=JSON.parse(data);cursor=Number(lines.find(l=>l.startsWith('id:'))?.slice(3))||cursor;if(!current())break;if(type==='snapshot'){host.researchActiveJob.text=v.text||'';if(v.phase)host.researchActiveJob.phase=v.phase;updateResearchJobView()}if(type==='stage'){host.researchActiveJob.phase=v.phase;host.researchActiveJob.text='';updateResearchJobView()}if(type==='terminal'){finished=true;break}}if(finished)break}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(finished&&current()){host.researchPending=false;host.researchStage='';host.researchJobController=null;host.researchActiveJob=null;host.researchRetry=null;await restoreResearchConversation(job.conversationId);return}await new Promise(r=>setTimeout(r,750));delay=1000;
 }catch(error){if(!current())return;host.researchActiveJob.phase='连接中断，正在续接…';updateResearchJobView();await new Promise(r=>setTimeout(r,delay));delay=Math.min(delay*2,10000)}
}
async function restoreResearchJob(id,epoch,owner){try{const result=await host.api('/api/research/jobs?conversationId='+encodeURIComponent(id),{cache:'no-store'});if(!researchCurrent(epoch,owner)||host.researchConversation?.id!==id)return false;if(result.job&&['queued','running','stopping'].includes(result.job.status)){host.researchRetry={requestId:result.job.requestId,question:host.researchConversation.pending?.question||result.job.question||''};void watchResearchJob(result.job);return true}return false}catch(error){if(researchCurrent(epoch,owner))host.researchError=error.message;return false}}
async function stopResearchJob(){if(!host.researchActiveJob)return;try{await host.api('/api/research/jobs/'+host.researchActiveJob.id+'/cancel',{method:'POST',body:'{}'});if(host.researchActiveJob){host.researchActiveJob.phase='正在停止';updateResearchJobView()}}catch(e){host.notify(e.message,true)}}
async function researchSelectBranch(leafId){if(host.researchPending||!host.researchConversation)return;const result=await host.api('/api/research/conversations/'+host.researchConversation.id+'/branch',{method:'POST',body:JSON.stringify({leafId,revision:host.researchConversation.revision})});host.researchConversation=result.conversation;host.researchSetSession(result.session);host.researchRefresh()}
async function researchReviseTurn(turn,edit){if(host.researchPending)return;const conversationId=host.researchConversation?.id,epoch=host.researchEpoch;const text=edit?await host.promptDialog({title:'编辑问题',value:turn.question,confirmLabel:'重新生成'}):turn.question;if(!text?.trim()||host.researchEpoch!==epoch||host.researchConversation?.id!==conversationId)return;try{const parent=host.researchConversation.branches?.find(b=>b.id===turn.id)?.parentId||null;await researchSelectBranch(parent);host.researchQuestion=text;host.researchRetry=null;host.researchRefresh();await aiResearchSearch()}catch(e){host.notify(e.message,true)}}
function researchBranchActions(turn){const row=host.el('div','research-turn-actions');const siblings=(host.researchConversation?.branches||[]).filter(b=>b.parentId===(host.researchConversation.branches.find(x=>x.id===turn.id)?.parentId||null));if(siblings.length>1){const select=host.el('select');select.setAttribute('aria-label','回答分支');siblings.forEach((b,i)=>select.add(new Option((i+1)+' / '+siblings.length+' · '+b.question.slice(0,25),b.id)));select.value=turn.id;select.disabled=host.researchPending;select.onchange=()=>{let id=select.value;const seen=new Set();while(!seen.has(id)){seen.add(id);const child=host.researchConversation.branches.filter(b=>b.parentId===id).at(-1);if(!child)break;id=child.id}void researchSelectBranch(id).catch(e=>host.notify(e.message,true))};row.append(select)}for(const [label,edit] of [['编辑问题',true],[turn.status==='error'?'重试':'重新生成',false]]){const b=host.btn(label,()=>void researchReviseTurn(turn,edit),'text-btn');b.disabled=host.researchPending;row.append(b)}return row}
async function researchHistorySearch(append=false){const epoch=host.researchEpoch,owner=host.session.user?.id,query=host.researchHistoryQuery,project=host.researchHistoryProject;const result=await host.api('/api/research/conversations?q='+encodeURIComponent(query)+'&project='+encodeURIComponent(project)+'&offset='+(append?host.researchHistoryNext||0:0));if(!researchCurrent(epoch,owner)||query!==host.researchHistoryQuery||project!==host.researchHistoryProject)return;host.researchHistory=append?[...host.researchHistory,...result.conversations]:result.conversations;host.researchHistoryNext=result.nextOffset;const focused=document.activeElement?.id==='researchHistoryQuery',caret=document.activeElement?.selectionStart;renderResearchSidebar();if(focused){const input=host.$('#researchHistoryQuery');input?.focus();if(typeof caret==='number')input?.setSelectionRange(caret,caret)}}
function researchHistoryControls(panel){const wrap=host.el('div','research-history-search'),search=host.el('input');search.id='researchHistoryQuery';search.type='search';search.placeholder='搜索全部对话';search.setAttribute('aria-label','搜索全部对话');search.value=host.researchHistoryQuery;search.oninput=()=>{host.researchHistoryQuery=search.value;clearTimeout(host.researchSearchTimer);host.researchSearchTimer=setTimeout(()=>void researchHistorySearch().catch(e=>host.notify(e.message,true)),300)};const select=host.el('select');select.setAttribute('aria-label','按研究项目筛选对话');select.add(new Option('全部项目',''));for(const topic of host.workspace.data.topics)select.add(new Option(topic.title,topic.id));select.value=host.researchHistoryProject;select.onchange=()=>{host.researchHistoryProject=select.value;void researchHistorySearch().catch(e=>host.notify(e.message,true))};wrap.append(search,select);panel.append(wrap)}
function researchConversationMenu(){const menu=host.el('details','research-conversation-menu');menu.append(host.el('summary','','更多'));menu.append(host.btn('重命名',async()=>{const conversation=host.researchConversation,epoch=host.researchEpoch;const title=await host.promptDialog({title:'对话名称',value:host.researchConversation.title,confirmLabel:'保存'});if(!title||host.researchEpoch!==epoch||host.researchConversation?.id!==conversation.id)return;try{const result=await host.api('/api/research/conversations/'+host.researchConversation.id,{method:'PATCH',body:JSON.stringify({title,revision:host.researchConversation.revision})});host.researchConversation=result.conversation;host.researchRefresh()}catch(e){host.notify(e.message,true)}},'text-btn'));for(const [format,label] of [['markdown','导出当前分支 Markdown'],['json','导出完整会话 JSON']]){const a=host.el('a','text-btn',label);a.href='/api/research/conversations/'+host.researchConversation.id+'/export?format='+format;a.download='conversation.'+(format==='json'?'json':'md');menu.append(a)}menu.append(host.btn('删除对话',async()=>{const conversationId=host.researchConversation.id,epoch=host.researchEpoch;if(!await host.promptDialog({title:'删除对话',message:'删除这段对话及其专属附件？已保存的项目证据会保留。',confirmLabel:'删除',destructive:true})||host.researchEpoch!==epoch||host.researchConversation?.id!==conversationId)return;const id=conversationId;try{await host.api('/api/research/conversations/'+id,{method:'DELETE'});host.newResearchConversation();host.researchHistory=host.researchHistory.filter(c=>c.id!==id);host.researchRefresh()}catch(e){host.notify(e.message,true)}},'text-btn'));return menu}
function subscriptions(p){renderResearch(p)}
function researchField(parent,label,tag,value,id){const wrapper=host.el('label','research-field',label),input=host.el(tag);input.value=value??'';input.id=id;input.setAttribute('aria-label',label);wrapper.append(input);parent.append(wrapper);return input}
function researchBubble(text,file=''){const row=host.el('div','research-user');if(file)row.append(host.el('div','research-file research-file-sent',file));row.append(host.el('div','research-bubble',text));return row}
function renderResearchSidebar(){
 let panel=host.$('#researchHistoryPanel');if(!panel){panel=host.el('section','research-history-panel');panel.id='researchHistoryPanel';panel.setAttribute('aria-label','对话记录');host.$('.sidebar-scroll')?.prepend(panel)}panel.replaceChildren();
 const fresh=host.iconRow(host.icons.notes,'新对话',host.newResearchConversation,'research-new-chat');fresh.disabled=host.researchNavigationBlocked();panel.append(fresh);researchHistoryControls(panel);
 const head=host.el('div','research-history-head');head.append(host.el('span','','最近对话'));const refresh=host.btn('↻',()=>void loadResearchHistory(false),'icon-button');refresh.setAttribute('aria-label','刷新对话记录');refresh.disabled=host.researchPending||host.researchLoading;head.append(refresh);panel.append(head);
 const list=host.el('div','research-history-list');list.setAttribute('role','list');const rows=host.researchHistory.slice();if(host.researchConversation?.id&&!rows.some(c=>c.id===host.researchConversation.id))rows.unshift(host.researchConversation);
 for(const c of rows){const row=host.el('div','research-history-row');row.setAttribute('role','listitem');const open=host.btn(c.title||'新对话',()=>void restoreResearchConversation(c.id),'research-history-item'+(c.id===host.researchConversation?.id?' active':''));open.title=c.title||'新对话';open.setAttribute('aria-current',c.id===host.researchConversation?.id?'page':'false');open.disabled=host.researchNavigationBlocked();row.append(open);list.append(row)}
 if(!rows.length)list.append(host.el('p','research-history-empty',host.researchLoading?'正在读取…':'还没有对话'));panel.append(list);for(const row of host.researchHistory)for(const hit of row.hits||[]){list.append(host.btn(hit.snippet,async()=>{await restoreResearchConversation(row.id);await researchSelectBranch(hit.id)},'research-history-hit'))}if(host.researchHistoryNext!==null)panel.append(host.btn('更多对话',()=>void researchHistorySearch(true),'text-btn'));
}
function researchSourceText(value){return String(value||'').replace(/<\/?[a-z][^>]*>/gi,' ').replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g,entity=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '})[entity]).replace(/\s+/g,' ').trim()}
function researchCitationTargets(source,mention){
 if(!source||!mention||!Array.isArray(mention.contextIds)||!mention.contextIds.length)return [];
 const targets=[...new Set(mention.contextIds)].map(id=>source.researchPassages?.get(id));
 return targets.every(Boolean)?targets:[];
}
function researchCitationMentions(text,mentions){
 const numbers=[...String(text||'').matchAll(/\[(\d+)\]/g)].map(match=>Number(match[1]));
 if(!Array.isArray(mentions)||mentions.length!==numbers.length||mentions.some((mention,i)=>!mention||mention.number!==numbers[i]||!Array.isArray(mention.contextIds)||!mention.contextIds.length||mention.contextIds.some(id=>typeof id!=='string'||!/^pqac-[A-Za-z0-9_-]{1,120}$/.test(id))))return [];
 return mentions;
}
function researchOpenCitation(source,mention,origin){
 const scope=source.closest('.research-turn')||source;
 scope.querySelectorAll('.research-evidence-passage.is-current').forEach(node=>node.classList.remove('is-current'));
 scope.querySelectorAll('.research-evidence').forEach(node=>{if(node.researchMappingNote)node.researchMappingNote.textContent=node.researchDefaultMappingNote;if(node.researchReturnButton)node.researchReturnButton.hidden=true});
 source.open=true;source.closest('.research-answer-sources')?.setAttribute('open','');
 const targets=researchCitationTargets(source,mention);
 targets.forEach(target=>{target.open=true;target.classList.add('is-current')});
 source.researchMappingNote.textContent=targets.length?'引用原文':'文献来源';
 source.researchCitationOrigin=origin;source.researchReturnButton.hidden=false;
 const target=targets[0]||source,behavior=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
 target.scrollIntoView({behavior,block:'center'});target.querySelector('summary')?.focus({preventScroll:true});
}
function researchAnswerBody(text,evidence,citationMentions=[]){
 const body=host.el('div','research-answer-text'),mentions=researchCitationMentions(text,citationMentions);let occurrence=0;
 for(const source of evidence.values()){source.researchDefaultMappingNote='';source.researchMappingNote.textContent=source.researchDefaultMappingNote}
 const inline=(container,value)=>String(value).split(/(\[\d+\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g).forEach(part=>{
  const match=part.match(/^\[(\d+)\]$/),mention=match?mentions[occurrence++]:null,source=match&&evidence.get(match[1]);
  if(source){const mapped=researchCitationTargets(source,mention).length>0,button=host.btn(part,()=>researchOpenCitation(source,mention,button),'research-citation');button.setAttribute('aria-label',(mapped?'定位引用 ':'查看引用 ')+match[1]+(mapped?' 的原文':''));button.title=mapped?'查看引用原文':'查看文献来源';container.append(button)}
  else if(part.startsWith('**')&&part.endsWith('**')){const node=host.el('strong');inline(node,part.slice(2,-2));container.append(node)}
  else if(part.startsWith('*')&&part.endsWith('*')){const node=host.el('em');inline(node,part.slice(1,-1));container.append(node)}
  else if(part.startsWith('`')&&part.endsWith('`')){occurrence+=[...part.matchAll(/\[\d+\]/g)].length;container.append(host.el('code','',part.slice(1,-1)))}
  else container.append(document.createTextNode(part));
 });
 for(const line of String(text||'本轮未生成回答。').split('\n')){if(!line.trim())continue;const heading=line.match(/^#{1,6}\s+(.+)$/),bullet=line.match(/^[-*]\s+(.+)$/);const node=host.el(heading?'h3':'p',bullet?'research-answer-bullet':'');inline(node,heading?heading[1]:bullet?bullet[1]:line);body.append(node)}return body;
}
function researchStep(label,open=false){const step=host.el('details','research-step');step.open=open;step.append(host.el('summary','',label));return step}
function researchProcessView(turn){return researchProcessPanel(turn.process,{citations:turn.answer?.citations||[],key:'turn:'+turn.id})}
function researchCitation(citation,terms=[]){const detail=host.el('details','research-evidence'),label=host.el('summary','research-evidence-head');label.append(host.el('span','research-evidence-number',String(citation.number)),host.hitEl('span','research-evidence-title',citation.title||'文献来源',terms));detail.append(label);detail.researchPassages=new Map();
 const body=host.el('div','research-evidence-body'),authors=String(citation.authors||'').split('; ').filter(Boolean),meta=[authors.length>3?authors.slice(0,3).join(', ')+' 等':authors.join(', '),citation.journal,String(citation.year||'').slice(0,4)].filter(Boolean);if(meta.length)body.append(host.el('p','research-evidence-meta',meta.join(' · ')));
 const tags=host.el('div','research-tags'),level={fulltext_passages:'原文',abstract:'摘要',metadata:'书目信息',web_page:'网页原文摘录',web_headline:'新闻标题',web_metadata:'项目资料',web_snippet:'搜索摘要'}[citation.evidenceLevel];if(citation.source)tags.append(host.el('span','research-tag',host.researchSourceNames[String(citation.source).toLowerCase()]||citation.source));if(level)tags.append(host.el('span','research-tag'+(citation.evidenceLevel==='metadata'?'':' is-good'),level));if(tags.childNodes.length)body.append(tags);
 const mapping=host.el('p','research-evidence-mapping-note');mapping.setAttribute('aria-live','polite');detail.researchMappingNote=mapping;body.append(mapping);
 const passages=Array.isArray(citation.passages)?citation.passages:[];
 for(const passage of passages){if(!passage||typeof passage.excerpt!=='string'||!passage.excerpt.trim())continue;
  const fragment=host.el('details','research-evidence-passage'),head=host.el('summary','research-evidence-passage-head'),kind=passage.evidenceLevel==='abstract'?'摘要':'原文';
  head.append(host.el('span','research-evidence-passage-kind',kind),host.el('span','research-evidence-passage-section',passage.section||''),host.el('span','research-evidence-passage-current','当前引用'));fragment.append(head);
  if(passage.extractionNote==='PDF text extraction; equations, tables and reading order may be incomplete.')fragment.append(host.el('p','research-evidence-extraction-note','PDF 文字提取，公式、表格和阅读顺序可能不完整。'));
  fragment.append(host.hitEl('p','research-evidence-passage-text',passage.excerpt,terms));if((citation.attachmentId||passage.attachmentId)&&Number.isInteger(passage.page))fragment.append(host.btn('打开 PDF 第 '+passage.page+' 页',()=>void host.openResearchPdf(citation,passage),'text-btn'));
  if(typeof passage.contextId==='string'&&/^pqac-[A-Za-z0-9_-]{1,120}$/.test(passage.contextId)){fragment.dataset.contextId=passage.contextId;detail.researchPassages.set(passage.contextId,detail.researchPassages.has(passage.contextId)?null:fragment)}
  body.append(fragment);
 }
 if(citation.webDate)body.append(host.el('p','research-evidence-meta',citation.webDate));
 if(citation.webExcerpt)body.append(host.hitEl('p','research-evidence-passage-text',citation.webExcerpt,terms));
 if(citation.quote){const quote=host.el('blockquote','research-evidence-quote');quote.append(host.el('span','research-evidence-quote-label','引用原文'),host.hitEl('p','',citation.quote,terms));body.append(quote)}
 if(citation.abstract){const abstract=host.el('details','research-evidence-abstract');abstract.append(host.el('summary','','摘要'),host.hitEl('p','',researchSourceText(citation.abstract),terms));body.append(abstract)}
 const links=host.el('div','research-evidence-links');if(citation.doi)links.append(host.el('span','research-evidence-doi','DOI '+citation.doi));if(citation.url||citation.doi)links.append(host.webLink('查看来源 ↗',citation.url||'https://doi.org/'+citation.doi));const back=host.btn('返回正文引用',()=>{const origin=detail.researchCitationOrigin;if(!origin?.isConnected)return;origin.scrollIntoView({behavior:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});origin.focus({preventScroll:true})},'research-evidence-return');back.hidden=true;detail.researchReturnButton=back;links.append(back);body.append(links);detail.append(body);return detail}
function selectResearchFollowup(turnId,text,context){
 if(host.workspace.busy||host.session.expired||host.researchPending||host.researchLoading||host.researchUncertainId||host.researchConversation?.pending||!researchCurrent(context.epoch,context.owner)||host.researchConversation?.id!==context.conversationId)return false;
 const turn=host.researchConversation?.turns?.at(-1);if(turn?.id!==turnId||turn.status!=='complete'||!turn.answer?.followUps?.some(value=>typeof value==='string'&&value.trim()===text))return false;
 if(host.researchQuestion.trim()&&host.researchQuestion.trim()!==text){host.notify('输入框中已有草稿，请先发送或清空');host.$('#researchQuestion')?.focus();return false}
 host.researchQuestion=text;host.researchMode='auto';host.researchRefresh();host.$('#researchQuestion')?.focus({preventScroll:true});return true
}
function researchTurnView(turn){const box=host.el('article','research-turn');box.append(researchBubble(turn.question,turn.fileName));if(turn.answer?.silent===true){box.dataset.turnId=turn.id;const process=researchProcessView(turn);if(process)box.append(process);return box}const reply=host.el('div','research-reply'),answer=turn.answer||{},citations=Array.isArray(answer.citations)?answer.citations:[],evidence=new Map();
 const byline=host.el('div','research-assistant-label');const mark=host.el('img','research-assistant-avatar kh-logo');mark.src='/knowhow-logo.png';mark.alt='';mark.width=22;mark.height=22;byline.append(mark,host.el('span','','KnowHow'));reply.append(byline);const process=researchProcessView(turn);if(process)reply.append(process);
 const terms=host.evidenceSearchTerms(turn.question,[],[...(turn.plan?.blocks||[]).flat(),...(turn.process?.search?.plan?.blocks||[]).flat()]);citations.forEach(c=>evidence.set(String(c.number),researchCitation(c,terms)));reply.append(researchAnswerBody(answer.text,evidence,answer.citationMentions));
 if(citations.length){const sources=host.el('details','research-answer-sources');const head=host.el('summary','research-sources-toggle');head.append(host.el('span','',(turn.action==='web'?'网页来源':'参考文献')+` (${citations.length})`),host.el('span','research-sources-chevron','⌄'));sources.append(head);for(const source of evidence.values())sources.append(source);reply.append(sources)}
 if(turn.status==='complete'&&turn.id===host.researchConversation?.turns?.at(-1)?.id&&Array.isArray(answer.followUps)&&answer.followUps.length){const context={conversationId:host.researchConversation.id,epoch:host.researchEpoch,owner:host.session.user?.id},follow=host.el('div','research-followups'),list=host.el('div','research-followup-list'),toggle=host.el('button','research-followups-head');toggle.type='button';toggle.setAttribute('aria-expanded',String(host.researchFollowupsOpen));toggle.append(researchBulbIcon(),host.el('span','','后续问题'),host.el('span','research-followups-chevron',host.researchFollowupsOpen?'⌃':'⌄'));toggle.onclick=()=>{host.researchFollowupsOpen=!host.researchFollowupsOpen;host.researchRefresh()};list.hidden=!host.researchFollowupsOpen;[...new Set(answer.followUps.filter(text=>typeof text==='string'&&text.trim()&&!/[<>]|\[\d+\]/.test(text)&&text.trim().length<=180).map(text=>text.trim()))].slice(0,3).forEach(text=>{const button=host.btn(text,()=>selectResearchFollowup(turn.id,text,context),'research-followup');button.prepend(host.el('span','research-followup-arrow','↳'));button.disabled=host.workspace.busy||host.session.expired||host.researchPending||host.researchLoading||Boolean(host.researchUncertainId||host.researchConversation?.pending);list.append(button)});if(list.childNodes.length){follow.append(toggle,list);reply.append(follow)}}
 if(turn.status==='complete'&&answer.text){
  const sources=citations.map(c=>{
   const url=host.safeURL(c.url)||host.safeURL(c.landingUrl)||(c.doi?'https://doi.org/'+encodeURI(c.doi):'');
   const passages=[...new Set([c.webExcerpt,c.quote,...(c.passages||[]).map(p=>p.excerpt)].filter(Boolean))];
   return ['['+c.number+'] '+c.title,url,...passages.map(p=>'> '+p.split('\n').join('\n> '))].filter(Boolean).join('\n\n');
  });
  reply.append(host.researchNoteAction(['# '+turn.question,answer.text,...sources].join('\n\n'),'answer-'+turn.id),host.btn('保存到研究项目',()=>host.saveProjectAnswer(turn,citations),'text-btn'));
 }
 reply.append(researchBranchActions(turn));box.append(reply);box.dataset.turnId=turn.id;box.querySelectorAll('details').forEach((node,index)=>node.dataset.researchKey=turn.id+':'+index);return box}
function answerStylePicker(){
 const choices=[['auto','自动'],['direct','直接回答'],['teach','教学讲解'],['research','研究分析'],['execute','执行协作']];
 const wrap=host.el('div','research-menu-wrap answer-style-picker');
 const trigger=host.btn('',()=>{},'research-model research-mode');
 trigger.id='researchAnswerStyle';
 trigger.disabled=host.researchPending||host.researchLoading;
 trigger.setAttribute('aria-haspopup','menu');
 trigger.setAttribute('aria-controls','researchAnswerStyleMenu');
 trigger.setAttribute('aria-expanded','false');
 const menu=host.el('div','answer-style-menu');
 menu.id='researchAnswerStyleMenu';
 menu.setAttribute('popover','auto');menu.setAttribute('role','menu');menu.setAttribute('aria-label','回答方式');
 const items=choices.map(([value,label])=>{
  const item=host.btn(label,()=>{host.researchAnswerStyle=value;sync();menu.hidePopover();trigger.focus()},'answer-style-item');
  item.setAttribute('role','menuitemradio');item.tabIndex=-1;menu.append(item);return item;
 });
 function sync(){
  const index=choices.findIndex(([value])=>value===host.researchAnswerStyle);
  trigger.textContent=choices[index][1];trigger.setAttribute('aria-label','回答方式，当前为'+choices[index][1]);
  items.forEach((item,i)=>item.setAttribute('aria-checked',String(i===index)));
 }
 function position(){
  const anchor=trigger.getBoundingClientRect(),gap=6,edge=8;
  const above=anchor.top-gap-edge,below=innerHeight-anchor.bottom-gap-edge;
  const up=above>=menu.scrollHeight||above>=below;
  menu.style.maxHeight=Math.max(0,up?above:below)+'px';
  menu.style.top=(up?Math.max(edge,anchor.top-gap-menu.offsetHeight):anchor.bottom+gap)+'px';
  menu.style.left=Math.max(edge,Math.min(anchor.right-menu.offsetWidth,document.documentElement.clientWidth-menu.offsetWidth-edge))+'px';
 }
 function open(){
  menu.showPopover();position();menu.querySelector('[aria-checked="true"]').focus({preventScroll:true});
 }
 trigger.onclick=null;trigger.popoverTargetElement=menu;trigger.popoverTargetAction='toggle';
 menu.addEventListener('toggle',e=>{if(e.newState==='open'&&menu.matches(':popover-open')){position();menu.querySelector('[aria-checked="true"]').focus({preventScroll:true})}});
 trigger.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();open()}};
 menu.onkeydown=e=>{
  const index=items.indexOf(document.activeElement);
  if(e.key==='Escape'||e.key==='Tab'){
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation()}
   menu.hidePopover();trigger.focus();return;
  }
  const next={ArrowDown:(index+1)%items.length,ArrowUp:(index+items.length-1)%items.length,Home:0,End:items.length-1}[e.key];
  if(next!==undefined){e.preventDefault();items[next].focus()}
 };
 let events=null,observer=null;
 function cleanup(){events?.abort();observer?.disconnect();events=observer=null}
 menu.addEventListener('beforetoggle',e=>{
  const opened=e.newState==='open';trigger.setAttribute('aria-expanded',String(opened));cleanup();
  if(opened){
   events=new AbortController();window.addEventListener('resize',position,{signal:events.signal});
   document.addEventListener('scroll',position,{capture:true,signal:events.signal});
   observer=new MutationObserver(()=>{if(!wrap.isConnected)cleanup()});
   observer.observe(document.querySelector('#content'),{childList:true,subtree:true});
  }
 });
 sync();wrap.append(trigger,menu);return wrap;
}
function renderResearch(p){
 if(host.researchOwner!==(host.session.user?.id||null))host.resetResearch();p.classList.add('research-page');
 renderResearchSidebar();
 const toolbar=host.el('div','research-toolbar'),heading=host.el('div'),toggle=host.btn('☰',()=>host.$('#menuToggle')?.click(),'icon-button research-sidebar-toggle');toggle.setAttribute('aria-label','展开对话记录');heading.append(host.el('h2','',host.researchConversation?.title||'新对话'));toolbar.append(toggle,heading);if(host.researchConversation)toolbar.append(researchConversationMenu());
 if(host.researchSession){const papersButton=host.btn('文献 · '+(host.researchSession.candidates?.length||0),()=>{host.researchPapersOpen=!host.researchPapersOpen;host.researchRefresh();if(host.researchPapersOpen)host.$('#researchPapers')?.focus({preventScroll:true})},'research-papers-toggle');papersButton.setAttribute('aria-expanded',String(host.researchPapersOpen));toolbar.append(papersButton)}p.append(toolbar);
 const workspace=host.el('div','research-workspace'+(host.researchPapersOpen&&host.researchSession?' papers-open':'')),scroll=host.el('div','research-scroll'),thread=host.el('div','research-thread');scroll.id='researchScroll';scroll.tabIndex=0;scroll.setAttribute('aria-label','对话消息');thread.id='researchThread';thread.setAttribute('aria-busy',String(host.researchPending||host.researchLoading));
 if(!host.researchConversation?.turns?.length&&!host.researchPending&&!host.researchLoading){const hero=host.el('div','research-hero');hero.append(host.el('h2','','你想研究什么问题？'));thread.append(hero)}
 for(const turn of host.researchConversation?.turns||[])thread.append(researchTurnView(turn));
 if(host.researchPending&&host.researchStage==='responding')thread.append(researchBubble(host.researchRetry?.question||host.researchQuestion,host.researchRetry?.file?.name||''));
 if(host.researchPending&&host.researchStage==='responding')thread.append(host.researchActiveJob?researchJobView():researchLiveView());else if(host.researchPending||host.researchLoading){const status=host.el('p','research-status',host.researchLoading?'正在恢复对话…':host.researchStage==='reading'?'正在提取附件文字…':host.researchStage==='importing'?'正在入库…':host.researchMode==='search'?'正在检索并整理文献…':'正在回复…');status.setAttribute('role','status');status.setAttribute('aria-live','polite');thread.append(status)}
 if(host.researchConversation?.pending&&!host.researchPending){const pending=host.el('div');const refreshPending=host.btn('刷新结果',()=>void restoreResearchConversation(host.researchConversation.id),'outline');refreshPending.disabled=host.researchLoading;pending.append(host.el('p','hint',host.researchObserver?'正在恢复结果…':'正在处理上一条消息'),refreshPending);if(host.researchObserver&&host.researchConversation.pending.process)pending.append(researchProcessPanel(host.researchConversation.pending.process,{live:true,key:'pending:'+host.researchConversation.pending.requestId}));if(researchPendingIsStale()){const recover=host.btn('恢复结果',()=>void recoverResearchPending(),'outline');recover.disabled=host.researchLoading||Boolean(host.researchObserver);pending.append(recover)}thread.append(pending)}
 if(host.researchError){const error=host.el('div','research-error');error.setAttribute('role','alert');error.append(host.el('p','',host.researchError));const settings=host.btn('管理 AI 服务',()=>window.openSettingsPanel?.('ai'),'text-btn');error.append(settings);if(host.researchUncertainId||host.researchConversation?.id)error.append(host.btn('刷新结果',()=>void restoreResearchConversation(host.researchUncertainId||host.researchConversation.id),'text-btn'));thread.append(error)}
 scroll.append(thread);workspace.append(scroll);
 if(host.researchSession&&host.researchPapersOpen){const papers=host.el('aside','research-papers');papers.id='researchPapers';papers.tabIndex=-1;papers.setAttribute('aria-label','本次文献');const paperHead=host.el('div','research-papers-head'),close=host.btn('×',()=>{host.researchPapersOpen=false;host.researchRefresh()},'icon-button');close.setAttribute('aria-label','关闭文献面板');paperHead.append(host.el('strong','',`文献 · ${host.researchSession.candidates?.length||0} 篇`),close);papers.append(paperHead);renderResearchResults(papers);papers.querySelectorAll('details').forEach((node,index)=>node.dataset.researchKey='papers:'+host.researchSession.id+':'+index);workspace.append(papers)}

 p.append(workspace);
 const dock=host.el('div','research-dock'),form=host.el('section','composer research-composer');form.id='researchForm';const question=host.el('textarea','research-query');question.id='researchQuestion';question.value=host.researchQuestion;question.rows=1;question.maxLength=2000;question.placeholder=host.researchStage==='responding'?'输入下一条消息':'发送消息';question.setAttribute('aria-label','研究问题');question.disabled=host.researchNavigationBlocked()||host.researchLoading;question.oninput=()=>{host.researchQuestion=question.value;host.researchMode='auto';const go=host.$('#aiResearchSearch');if(go)go.disabled=!host.researchActiveJob&&(host.researchPending||!(host.researchQuestion.trim()||host.researchFile))};question.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault?.();aiResearchSearch()}};form.append(question);
 if(host.researchStage==='reading')form.prepend(host.el('div','research-file research-status','正在读取文件…'));
 if(host.researchFile){const chip=host.el('div','research-file');chip.append(host.el('span','research-file-icon',/\.pdf$/i.test(host.researchFile.name)?'PDF':'TXT'),host.el('span','research-file-name',host.researchFile.name));const x=host.btn('×',()=>{host.researchFile=null;host.researchRefresh()},'icon-button');x.setAttribute('aria-label','移除文件 '+host.researchFile.name);x.disabled=host.researchPending;chip.append(x);form.prepend(chip)}
 const bar=host.el('div','composer-actions research-bar'),addWrap=host.el('div','research-menu-wrap'),add=host.btn('＋',()=>{host.researchMenu=host.researchMenu==='add'?'':'add';host.researchRefresh()},'icon-button research-add');add.id='researchAdd';add.setAttribute('aria-label','添加');add.setAttribute('aria-expanded',String(host.researchMenu==='add'));add.disabled=host.researchPending;addWrap.append(add);
 const picker=host.el('input');picker.type='file';picker.hidden=true;picker.accept='.pdf,.txt,.md,.tex,.bib,application/pdf,text/plain,text/markdown';picker.id='researchFileInput';picker.onchange=()=>{const file=picker.files?.[0];picker.value='';if(file)attachResearchFile(file)};addWrap.append(picker);
 if(host.researchMenu==='add'){const menu=host.el('div','research-menu');const up=host.btn('',()=>{host.researchMenu='';host.researchRefresh();host.$('#researchFileInput')?.click?.()},'research-menu-item');up.id='researchUpload';host.append(up,host.el('span','research-menu-glyph','⎘'),host.el('span','','上传文件'));menu.append(up);addWrap.append(menu)}
 const modelWrap=host.el('div','research-menu-wrap research-model-wrap'),active=host.researchProviders?.find(p=>p.active),model=host.btn(active?active.model:'选择模型',()=>{host.researchMenu=host.researchMenu==='model'?'':'model';if(host.researchMenu==='model')loadResearchProviders();host.researchRefresh()},'research-model');model.id='researchModel';model.setAttribute('aria-label','AI 模型');model.setAttribute('aria-expanded',String(host.researchMenu==='model'));model.disabled=host.researchPending;modelWrap.append(model);
 if(host.researchMenu==='model'){const menu=host.el('div','research-menu');if(!host.researchProviders)menu.append(host.el('p','hint','正在读取…'));else{host.researchProviders.filter(p=>p.hasKey).forEach(p=>{const item=host.btn('',()=>switchResearchProvider(p),'research-menu-item'+(p.active?' active':''));host.append(item,host.el('span','research-menu-label',p.model),host.el('span','research-menu-value',p.name+(p.active?' ✓':'')));menu.append(item)});if(!host.researchProviders.some(p=>p.hasKey))menu.append(host.el('p','hint','还没有可用的 AI 服务'))}const manage=host.btn('管理 AI 服务…',()=>{host.researchMenu='';host.researchRefresh();window.openSettingsPanel?.('ai')},'research-menu-item research-menu-manage');menu.append(manage);modelWrap.append(menu)}
 const answerStyle=answerStylePicker();
 const go=host.btn(host.researchActiveJob?'■':host.researchPending?'…':'↑',()=>host.researchActiveJob?stopResearchJob():aiResearchSearch(),'send-button');go.id='aiResearchSearch';go.setAttribute('aria-label',host.researchActiveJob?'停止生成':'发送消息并使用配置的模型');go.disabled=!host.researchActiveJob&&(host.researchPending||!(host.researchQuestion.trim()||host.researchFile));const options=host.el('details','research-composer-options');options.append(host.el('summary','','模型与回答方式'),modelWrap,answerStyle);host.append(bar,addWrap,options,go);form.append(bar);
 const binding=host.researchConversation?.projectBinding||host.projectRequest().projectBinding;if(binding){const project=workspace.data.topics.find(t=>t.id===binding.id);form.prepend(host.el('p','research-focus-summary',[project?.title,project?.project?.questions?.find(q=>q.id===binding.questionId)?.text].filter(Boolean).join(' · ')))}
 if(host.researchConversation?.attachment&&!host.researchFile){const attachment=host.researchConversation.attachment;form.prepend(host.el('p','research-focus-summary','附件：'+(attachment.fileName||attachment.name||'文字摘录')))}
 if(host.researchFocus.size){const focus=host.el('div','research-focus-summary'),chip=host.el('span','research-focus-chip'),clear=host.btn('×',()=>{host.researchFocus.clear();host.researchRefresh()},'icon-button');clear.setAttribute('aria-label','取消关注全部文献');chip.append(host.el('span','',`关注 ${host.researchFocus.size} 篇文献`),clear);focus.append(chip);form.prepend(focus)}
 go.disabled=!host.researchActiveJob&&(host.researchPending||host.researchLoading||!(host.researchQuestion.trim()||host.researchFile));dock.append(form);p.append(dock);if(!host.researchProviders&&!host.researchProviderLoading)void loadResearchProviders();
 if(host.researchScrollToEnd){host.researchScrollToEnd=false;requestAnimationFrame(()=>{if(host.route.view==='subscriptions'){const scroller=host.$('#researchScroll');if(scroller){const last=host.$('#researchThread')?.querySelector('.research-turn:last-of-type');scroller.scrollTop=host.researchPending||!last?scroller.scrollHeight:last.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop-20;if(!host.researchPending&&!host.researchLoading)host.$('#researchQuestion')?.focus({preventScroll:true})}}})}
 if(!host.researchInitialized&&!host.session.expired){host.researchInitialized=true;void loadResearchHistory(true)}
}
async function loadResearchHistory(restore=false){if(host.researchLoading||host.researchPending||host.session.expired)return;const epoch=host.researchEpoch,owner=host.session.user?.id;host.researchLoading=true;host.researchRefresh();let saved='';try{const result=await host.api('/api/research/conversations',{cache:'no-store'});if(!researchCurrent(epoch,owner))return;if(!Array.isArray(result.conversations))throw Error('对话列表响应不完整');host.researchHistory=result.conversations;if(restore&&!host.researchConversation){try{saved=localStorage.getItem(host.researchStorageKey())||''}catch{}}}catch(error){if(researchCurrent(epoch,owner))host.researchError='读取历史失败：'+error.message}finally{if(researchCurrent(epoch,owner)){host.researchLoading=false;host.researchRefresh()}}if(saved&&researchCurrent(epoch,owner))await restoreResearchConversation(saved)}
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
function researchDuplicate(c){const doi=host.doiKey(c.doi||c.provenance?.identifiers?.doi),pmid=String(c.pmid||c.provenance?.identifiers?.pmid||'');return host.workspace.data.items.some(item=>Boolean(doi&&host.doiKey(item.doi||item.provenance?.identifiers?.doi)===doi||pmid&&String(item.pmid||item.provenance?.identifiers?.pmid||'')===pmid))}
function researchChosen(){return (host.researchSession?.candidates||[]).filter(c=>host.researchSelection.has(c.id)&&!researchDuplicate(c))}
function researchImportReady(){return !host.researchPending&&!host.researchLoading&&!host.workspace.busy&&host.researchConsent&&researchChosen().length>0&&researchChosen().every(c=>['article','review'].includes(host.researchTypes[c.id]))}
function renderResearchResults(p){
 const session=host.researchSession,panel=host.el('section','panel research-results');panel.id='researchResults';const candidates=session.candidates||[];
 const sources=[...(Array.isArray(session.sources)?session.sources:Object.entries(session.sources||{}).map(([source,v])=>({source,...v}))),...(Array.isArray(session.agentSources)?session.agentSources:[])];const failures=sources.filter(s=>['error','failed','unavailable','partial'].includes(s.status));const completed=sources.some(s=>['ok','empty','complete','partial'].includes(s.status));
 if(!candidates.length)panel.append(host.el('p','',!completed&&sources.length?'本次检索未完成，请重试或更换来源。':failures.length?'可用来源没有匹配结果；部分来源未完成。':'没有匹配结果。请调整关键词组或年份。'));;
 const actions=host.el('div','research-import');const destination=host.el('div','research-options'),collectionSelect=researchField(destination,'收藏集（可选）','select',host.researchCollection,'researchCollection');collectionSelect.add(new Option('不加入收藏集',''));host.workspace.data.collections.forEach(c=>collectionSelect.add(new Option(c.name,c.id)));collectionSelect.value=host.researchCollection;collectionSelect.onchange=()=>{host.researchCollection=collectionSelect.value;host.researchConsent=false;host.researchRefresh()};const topic=researchField(destination,'知识域（可选）','select',host.researchTopic,'researchTopic');topic.add(new Option('不关联知识域',''));host.workspace.data.topics.forEach(t=>topic.add(new Option(t.title,t.id)));topic.value=host.researchTopic;topic.onchange=()=>{host.researchTopic=topic.value;host.researchConsent=false;host.researchRefresh()};if(host.researchTopic){const relation=researchField(destination,'关联类型','select',host.researchRelation,'researchRelation');for(const name of ['补充','挑战','迁移','前置'])relation.add(new Option(name,name));relation.value=host.researchRelation;relation.onchange=()=>{host.researchRelation=relation.value;host.researchConsent=false;host.researchRefresh()}}actions.append(destination);
 const consentLabel=host.el('label','review-choice'),consent=host.el('input');consent.type='checkbox';consent.checked=host.researchConsent;consent.disabled=host.researchPending;consent.setAttribute('aria-label','确认入库所选文献');const count=host.el('span'),importButton=host.btn('入库所选',importResearchSelection,'primary');importButton.id='importResearch';const update=()=>{count.textContent=`已选 ${researchChosen().length} 条`;host.setReviewDisabled(importButton,!researchImportReady())};consent.onchange=()=>{host.researchConsent=consent.checked;update()};host.append(consentLabel,consent,host.el('span','','确认文献类型和入库位置'));host.append(actions,consentLabel,count,importButton);
 const list=host.el('div','research-result-list');candidates.slice(0,60).forEach((c,index)=>{const terms=host.evidenceSearchTerms(session.plan?.question,c.rank?.matchedTerms||[],(session.plan?.blocks||[]).flat());const row=host.el('article','research-candidate'),heading=host.el('label','review-choice'),check=host.el('input');check.type='checkbox';check.checked=host.researchSelection.has(c.id);check.disabled=host.researchPending||researchDuplicate(c);check.setAttribute('aria-label','选择文献 '+c.title);check.onchange=()=>{if(check.checked)host.researchSelection.add(c.id);else host.researchSelection.delete(c.id);host.researchConsent=false;host.researchRefresh()};host.append(heading,check,host.hitEl('strong','',`[${index+1}] ${c.title}`,terms));const tags=host.el('div','research-tags'),tag=(label,kind='',title='')=>{const node=host.el('span','research-tag'+(kind?' '+kind:''),label);if(title)node.title=title;tags.append(node)};
 tag(host.researchSourceNames[c.source]||c.source);const kind=c.source==='arXiv'?'预印本':c.type==='review'?'综述':c.type==='article'?'论文':'';if(kind)tag(kind);
 if(c.rank?.concepts)tag(`概念 ${c.rank.matchedConcepts}/${c.rank.concepts}`,c.rank.matchedConcepts===c.rank.concepts?'is-good':'','检索概念覆盖');if(c.citedBy!=null)tag(`被引 ${c.citedBy}`);
 if(c.agent)tag('AI 判定相关','is-good',c.agent.reason||'');if(c.passages?.length)tag('附原文','is-good');if(c.via)tag(c.via.kind==='reference'?'参考文献扩展':'被引扩展','',c.via.seedTitle?'来自：'+c.via.seedTitle:'');
 row.append(heading,host.el('p','review-metadata',[c.journal,c.date||c.year].filter(Boolean).join(' · ')),tags,host.el('p','review-authors',Array.isArray(c.authors)?c.authors.join(', '):c.authors||'作者未提供'));if(c.abstract)row.append(host.hitEl('p','research-candidate-snippet',host.searchHitSnippet(terms,researchSourceText(c.abstract))||researchSourceText(c.abstract),terms));
 const detail=host.el('details','research-abstract');detail.append(host.el('summary','','摘要与来源'),host.hitEl('p','',researchSourceText(c.abstract)||'暂无摘要',terms));if(c.doi)detail.append(host.el('p','','DOI：'+c.doi));if(c.pmid)detail.append(host.el('p','','PMID：'+c.pmid));if(c.url||c.doi)detail.append(host.link('查看原文 ↗',c.url||'https://doi.org/'+c.doi));if(c.rank?.matchedTerms?.length)detail.append(host.hitEl('p','hint','匹配词：'+c.rank.matchedTerms.join('、'),terms));if(c.agent?.reason)detail.append(host.el('p','hint','AI 判定理由：'+c.agent.reason));if(c.via?.seedTitle)detail.append(host.el('p','hint',`来自：${c.via.seedTitle}${c.via.section?'（'+c.via.section+'）':''}`));for(const passage of c.passages||[])detail.append(host.el('p','hint','原文'+(passage.section?'（'+passage.section+'）':'')+'：'+passage.excerpt.slice(0,600)+(passage.excerpt.length>600?'…':'')));row.append(detail);
 const focusActions=host.el('div','research-paper-actions'),focus=host.btn(host.researchFocus.has(c.id)?'✓ 正在关注':'关注此文献',()=>{if(host.researchFocus.has(c.id))host.researchFocus.delete(c.id);else if(host.researchFocus.size<8)host.researchFocus.add(c.id);else{host.notify('每轮最多关注 8 篇文献',true);return}host.researchRefresh()},'outline');focus.disabled=host.researchPending||host.researchLoading;focus.setAttribute('aria-pressed',String(host.researchFocus.has(c.id)));const ask=host.btn('介绍这篇',()=>{host.researchFocus=new Set([c.id]);host.researchMode='answer';host.researchQuestion='请介绍这篇文献的研究问题、方法和主要发现。';host.researchRefresh();host.$('#researchQuestion')?.focus()},'text-btn');ask.disabled=host.researchPending||host.researchLoading;focusActions.append(focus,ask,host.oaControl(c));row.append(focusActions);
 if(researchDuplicate(c))row.append(host.el('span','pill','已在资料库'));else if(host.researchSelection.has(c.id)){const type=researchField(row,'文献类型','select',host.researchTypes[c.id]||'','researchType_'+c.id);type.add(new Option('选择类型',''));type.add(new Option('研究论文','article'));type.add(new Option('综述','review'));type.value=host.researchTypes[c.id]||'';type.disabled=host.researchPending;type.onchange=()=>{host.researchTypes[c.id]=type.value;host.researchConsent=false;consent.checked=false;update()}}list.append(row)});panel.append(list);if(researchChosen().length)panel.append(actions);update();p.append(panel);
}
async function importResearchSelection(){
 if(!researchImportReady()||host.session.expired)return;
 const session=host.researchSession,chosen=researchChosen(),previewRevision=host.workspace.revision,epoch=host.researchEpoch,owner=host.session.user?.id;let committed=false;
 const current=()=>epoch===host.researchEpoch&&!host.session.expired&&host.session.user?.id===owner;
 host.researchPending=true;host.researchStage='importing';host.researchConsent=false;host.lock(true);host.researchRefresh();
 try{
  const result=await host.api('/api/research/import',{method:'POST',body:JSON.stringify({sessionId:session.id,candidateIds:chosen.map(c=>c.id),revision:previewRevision,confirmed:true,typeConfirmations:Object.fromEntries(chosen.map(c=>[c.id,host.researchTypes[c.id]])),...(host.researchTopic?{topicId:host.researchTopic,relation:host.researchRelation}:{}),...(host.researchCollection?{collectionId:host.researchCollection}:{})})});
  if(!current())return;committed=true;
  if(!result.state||result.revision===undefined)throw Error('入库响应不完整');
  const verified=await host.api('/api/state',{cache:'no-store'});
  if(!current())return;
  if(verified.revision!==result.revision||JSON.stringify(verified.state)!==JSON.stringify(result.state))throw Error('云端读回与入库结果不一致');
  host.workspace.data=verified.state;host.workspace.revision=verified.revision;host.queueImportedOriginals(chosen);host.researchSelection.clear();host.researchTypes={};
  host.notify(`已入库 ${result.result?.added||0} 条${result.result?.skipped?'，跳过 '+result.result.skipped+' 条重复文献':''}`);
 }catch(error){if(current()){host.researchError=(committed?'入库已提交，但尚未验证：':'')+error.message+' 请刷新资料库后重新核对并确认。';host.researchSelection.clear();host.researchTypes={}}}
 finally{host.lock(false);if(current()){host.researchPending=false;host.researchStage='';host.render()}}
}
return {subscriptions};
}
