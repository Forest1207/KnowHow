// Project UI is bundled by sync-ui.mjs; shared contracts are loaded before init.
let projectPage='',draftProjectChat=null,projectTab='overview',projectModel=null,projectTaskFilter='all';
const projectStatuses=['未开始','研究中','已有结论','仍有争议'];
const projectKinds={claim:'结论',evidence:'证据',task:'下一步任务',item:'文献',note:'笔记'};
const projectLevelLabels={metadata:'仅元数据',abstract:'摘要',fulltext_passages:'全文摘录',webpage:'网页摘录',user_note:'用户笔记',user_excerpt:'用户选取的 PDF 摘录',legacy:'历史来源（范围未记录）'};
function projectSelectField(name,label,options,value){const input=selectField(name,label,options,value);input.setAttribute('aria-label',label);return input}
function projectDraftId(key){const k='knowhow-project-id:'+sessionUser.id+':'+key;try{const old=sessionStorage.getItem(k);if(old)return old;const id=uid();sessionStorage.setItem(k,id);return id}catch{return uid()}}
function projectData(t){return projectModel.projectData(t)}
function projectTopics(){return state.topics.filter(t=>t.project||(!t.parentId&&(!t.canvasKind||t.canvasKind==='topic')&&!t.projectRef&&!t.canvasSourceKind&&!t.canvasNoteId&&!t.canvasText&&!isCanvasShape(t)))}
function currentProject(id){const t=projectTopics().find(t=>t.id===id);if(!t)throw Error('项目已移除');return t}
function openProject(id){if(projectPage!==id)projectTab='overview';projectPage=id;view='topics';render()}
function localProjectDay(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function recordTitle(r){if(r.kind==='item')return liveItems().find(i=>i.id===r.sourceId)?.title||r.text;if(r.kind==='note')return state.notes?.find(n=>n.id===r.sourceId)?.body?.split('\n').find(l=>l.trim())||r.text;return r.text}
function openProjectSource(r){if(r.kind==='note'){if(!state.notes?.some(n=>n.id===r.sourceId)){notify('原笔记已移除');return}view='notes';void switchNote(r.sourceId).then(()=>render());return}if(!liveItems().some(i=>i.id===r.sourceId)){notify('原资料已移除');return}view='library';collection='all';query='';tag='';selected=r.sourceId;detailTab='reading';render()}
function projectSourceView(parent,source){
 const box=el('div','project-source');box.append(el('span','pill',projectLevelLabels[source.level]||projectLevelLabels.legacy),el('span','hint',projectModel.sourceStatus(state,source)));
 if(source.quote)box.append(el('blockquote','',source.quote));if(source.locator)box.append(el('p','hint',source.locator));
 const url=safeURL(source.url);if(url){const a=el('a','text-btn',source.title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';box.append(a)}else box.append(el('span','',source.title));
 if(source.kind==='citation'&&source.attachmentId&&source.page)box.append(btn('返回原文 · 第 '+source.page+' 页',()=>void openResearchPdf(source,{page:source.page,excerpt:source.quote}),'text-btn'));
 if(source.kind==='attachment')box.append(btn('返回原文 · 第 '+source.page+' 页',()=>{const a=state.items.find(i=>i.id===source.sourceId&&!i.deletedAt)?.attachments?.find(a=>a.id===source.attachmentId);if(a)void previewAttachment(a,{page:source.page});else notify('原附件已移除，摘录仍保留',true)},'text-btn'));
 if(['item','note'].includes(source.kind)&&source.sourceId)box.append(btn('查看原资料',()=>openProjectSource({kind:source.kind,sourceId:source.sourceId}),'text-btn'));parent.append(box);
}
// A form keeps its original revision and stable request ID until success or explicit refresh.
function projectEditor(titleText,projectId,key,makeOperation,fill){
 const owner=sessionUser.id,epoch=sessionEpoch,storageKey='knowhow-project-draft:'+owner+':'+key;let expectedRevision=revision,receipt=null,saving=false,errorBox,reloadButton,retryButton;
 const sessionCurrent=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&!sessionExpired;
 const current=()=>sessionCurrent()&&editing===submit&&$('#editor').open;
 const stash=()=>{if(!current()||saving)return;try{sessionStorage.setItem(storageKey,JSON.stringify({revision:expectedRevision,receipt,values:[...$('#fields').querySelectorAll('[name]')].map(i=>[i.name,i.value])}))}catch{}};
 const adopt=d=>{if(!d?.state||!Number.isSafeInteger(d.revision)||!workspaceResponseCanAdvance(d))throw Error('保存结果未确认');state=d.state;revision=d.revision;libraryUndoStack=[];libraryRedoStack=[]};
 const freeze=value=>{for(const i of $('#fields').querySelectorAll('input,textarea,select,button'))i.disabled=value;$('#saveEditor').disabled=value};
 const finish=()=>{const visible=current();try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}if(visible){$('#editor').close();if(projectId)projectPage=projectId;render()}notify('项目已保存')};
 async function send(payload){
  if(!current()||saving||busy)return; if(canvasGeometryStatus().pending){throw Error('请先完成画布位置保存，再保存项目')}
  saving=true;freeze(true);lock(true);errorBox.textContent='';
  try{const d=await api('/api/projects/'+encodeURIComponent(projectId),{method:'PATCH',body:JSON.stringify(payload)});if(!sessionCurrent())return;adopt(d);finish()}
  catch(error){if(current()){if([400,404,410,413].includes(error.status))receipt=null;errorBox.textContent=error.message;reloadButton.hidden=false;retryButton.hidden=!receipt;}else if(sessionCurrent())notify(error.message,true)}
  finally{lock(false);saving=false;if(current()){freeze(false);if(receipt)for(const i of $('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;stash()}}
 }
 async function submit(form){
  if(!current()||saving)return;if(receipt){await send(receipt);return}const operation=makeOperation(form),fingerprint=JSON.stringify(operation);
  if(receipt&&receipt.fingerprint!==fingerprint)throw Error('上次保存尚未核实，请先载入最新项目或重试原操作。草稿已保留。');
  if(!receipt)receipt={fingerprint,requestId:crypto.randomUUID(),revision:expectedRevision,operation};stash();await send(receipt);
 }
 openEditor(titleText,submit);fill();
 errorBox=el('p','wide project-form-error');errorBox.setAttribute('role','status');
 reloadButton=btn('载入最新项目，保留草稿',async()=>{
  if(!current()||saving||busy)return;saving=true;freeze(true);lock(true);
  try{const d=await api('/api/state',{cache:'no-store'});if(!current())return;adopt(d);const p=state.topics.find(t=>t.id===projectId)?.project;
   if(receipt&&p?.receipts?.some(r=>r.id===receipt.requestId)){finish();return}
   expectedRevision=revision;receipt=null;
   const live=p?{questions:p.questions,records:p.records}:null;
   errorBox.textContent='已载入最新项目。请对照下方云端内容核对草稿，再明确保存。';
   let comparison=$('#projectConflictComparison');if(!comparison){comparison=el('details','wide');comparison.id='projectConflictComparison';comparison.append(el('summary','','查看最新云端问题与记录'),el('pre'));$('#fields').append(comparison)}comparison.lastChild.textContent=JSON.stringify(live,null,2);
   retryButton.hidden=true;
  }catch(e){if(current())errorBox.textContent=e.message}finally{lock(false);saving=false;if(current()){freeze(false);if(receipt)for(const i of $('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;stash()}}
 },'outline');reloadButton.hidden=true;
 retryButton=btn('重试原操作',()=>{if(receipt)void send(receipt)},'outline');retryButton.hidden=true;
 const discard=btn('放弃此草稿',()=>{if(saving)return;if(confirm('放弃此表单的未保存内容？')){try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}$('#editor').close()}},'text-btn');
 $('#fields').append(errorBox,reloadButton,retryButton,discard);
 try{const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(saved&&Array.isArray(saved.values)){expectedRevision=saved.revision;receipt=saved.receipt;for(const [name,value]of saved.values){const i=[...$('#fields').querySelectorAll('[name]')].find(i=>i.name===name);if(i){i.value=value;i.dispatchEvent(new Event('change'))}}errorBox.textContent='已恢复本页草稿；保存时将核对云端版本。';reloadButton.hidden=false;retryButton.hidden=!receipt}}catch{}
 if(receipt)for(const i of $('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;
 $('#fields').oninput=$('#fields').onchange=stash;
}
function createProject(){const id=projectDraftId('create'),qid=id+'-core';projectEditor('新建研究项目',id,'create',f=>({type:'create',title:f.get('name').trim()||f.get('core').trim().slice(0,80),question:f.get('core').trim(),questionId:qid}),()=>{const core=field('core','核心研究问题','','textarea',true);core.required=true;core.maxLength=2000;field('name','项目简称（选填）').maxLength=300})}
function projectQuestionEditor(t,kind,existing){const id=existing?.id||projectDraftId(t.id+':question:'+kind);projectEditor(existing?'编辑问题':'新增'+(kind==='gap'?'未解决问题':'研究问题'),t.id,t.id+':question:'+(existing?.id||kind),f=>({type:'question.save',question:{id,kind,text:f.get('text').trim(),status:f.get('status')}}),()=>{const input=field('text','问题',existing?.text,'textarea',true);input.required=true;input.maxLength=2000;projectSelectField('status','状态',projectStatuses.map(s=>[s,s]),existing?.status||'未开始')})}
function projectDelete(t,operation,message,key){projectEditor('确认删除',t.id,t.id+':delete:'+key,()=>operation,()=>{$('#fields').append(el('p','wide',message))})}
function linkProjectSource(t,q){const sources=[...liveItems().map(i=>({kind:'item',id:i.id,label:i.title})),...(state.notes||[]).map(n=>({kind:'note',id:n.id,label:noteTitle(n.body)}))];if(!sources.length){notify('请先添加文献或笔记');return}const id=projectDraftId(t.id+':link:'+q.id);projectEditor('关联已有资料',t.id,t.id+':link:'+q.id,f=>{const s=sources[Number(f.get('source'))];if(!s)throw Error('请选择资料');return {type:'record.save',record:{id,questionId:q.id,kind:s.kind,sourceId:s.id,text:s.label}}},()=>projectSelectField('source','资料',sources.map((s,i)=>[String(i),projectKinds[s.kind]+' · '+s.label]),'0'))}
function projectRecordEditor(t,q,kind,existing=null,ai=null){
 const data=projectData(t),id=existing?.id||projectDraftId(t.id+':record:'+(ai?.turn.id||q.id+':'+kind)),claims=data.records.filter(r=>r.kind==='claim'&&r.questionId===q.id);
 const sources=ai?(ai.citations||[]).map(c=>({key:'citation:'+c.number,label:c.title,selection:{kind:'citation',conversationId:ai.conversationId,turnId:ai.turn.id,number:c.number},text:[c.abstract,c.webExcerpt,c.quote,...(c.passages||[]).map(p=>p.excerpt)].filter(Boolean).join('\n\n')})):[...liveItems().map(i=>({key:'item:'+i.id,label:i.title,selection:{kind:'item',sourceId:i.id},text:i.abstract||''})),...(state.notes||[]).map(n=>({key:'note:'+n.id,label:noteTitle(n.body),selection:{kind:'note',sourceId:n.id},text:n.body}))];
 let readLinks=()=>[],sourceSelect,quoteInput,preview;
 projectEditor(existing?'编辑'+projectKinds[kind]:'保存'+projectKinds[kind],t.id,t.id+':record:'+(existing?.id||ai?.turn.id||q.id+':'+kind),f=>{
  const record={id,questionId:q.id,kind,text:f.get('text').trim()};
  if(kind==='task'){record.status=f.get('status');record.dueDate=f.get('dueDate')}
  if(kind==='evidence')record.links=readLinks();
  const selected=sources.find(s=>s.key===f.get('source'));
  if(kind==='evidence'&&!selected&&!existing?.sources?.length)throw Error('证据必须选择来源');
  return {type:'record.save',record,...(selected?{source:{...selected.selection,quote:f.get('quote')||''}}:{})};
 },()=>{
  const input=field('text',kind==='evidence'?'这条证据支持什么具体论述？':'内容',existing?.text||ai?.turn.answer.text||'','textarea',true);input.required=true;input.maxLength=30000;
  if(kind==='task'){projectSelectField('status','任务状态',projectModel.TASK_STATUSES.map(s=>[s,s]),existing?.status||'待办');field('dueDate','截止日期（选填）',existing?.dueDate||'','date')}
  if(kind==='evidence'||ai?.citations.length){
   sourceSelect=projectSelectField('source',existing?.sources?.length?'来源（不替换则保留原快照）':'选择来源',[['',existing?.sources?.length?'保留原来源快照':'请选择来源'],...sources.map(s=>[s.key,s.label])],'');
   preview=el('pre','wide project-source-preview');preview.setAttribute('aria-label','可核对的来源文字');$('#fields').append(preview);
   quoteInput=field('quote','选择后粘贴准确摘录（最多 2000 字，可留空保存元数据）','','textarea',true);quoteInput.maxLength=2000;
   sourceSelect.onchange=()=>{const selected=sources.find(s=>s.key===sourceSelect.value);preview.textContent=selected?.text||'没有可用摘录；仅能记录元数据。';quoteInput.value='';quoteInput.disabled=!selected};sourceSelect.onchange();
   if(existing)for(const s of existing.sources||[])projectSourceView($('#fields'),s);
  }
  if(kind==='evidence'){
   const area=el('fieldset','wide project-stance-fields');area.append(el('legend','','针对结论的立场'));const selects=[];
   for(const claim of claims){const label=el('label','',claim.text),select=el('select');select.name='stance:'+claim.id;for(const value of ['不关联',...projectModel.STANCES])select.add(new Option(value,value));select.value=existing?.links?.find(l=>l.claimId===claim.id)?.stance||'不关联';label.append(select);area.append(label);selects.push([claim.id,select])}
   if(!claims.length)area.append(el('p','hint','尚无结论，证据将保留在“待分类”。建立结论后可编辑关联。'));$('#fields').append(area);readLinks=()=>selects.filter(([,s])=>s.value!=='不关联').map(([claimId,s])=>({claimId,stance:s.value}));
  }
 });
}
function projectReadingEditor(t,item){const old=projectData(t).reading.find(r=>r.itemId===item.id)?.status||'未读';projectEditor('阅读状态 · '+item.title,t.id,t.id+':read:'+item.id,f=>({type:'reading.set',itemId:item.id,status:f.get('status')}),()=>projectSelectField('status','阅读状态',projectModel.READING_STATUSES.map(s=>[s,s]),old))}
function renderProjectRecord(parent,t,q,r,{compact=false}={}){
 const row=el('article','project-record');row.dataset.recordId=r.id;row.append(el('strong','',projectKinds[r.kind]));
 if(['item','note'].includes(r.kind)){row.append(btn(recordTitle(r),()=>openProjectSource(r),'text-btn'));if(r.kind==='item'){const item=liveItems().find(i=>i.id===r.sourceId);if(item)row.append(oaControl(item),btn(projectData(t).reading.find(s=>s.itemId===item.id)?.status||'未读',()=>projectReadingEditor(t,item),'outline'));else row.append(el('span','hint','原资料不可用'))}}else row.append(el('p','project-record-text',r.text));
 if(r.kind==='task'){row.append(el('span','pill',r.status));if(r.dueDate)row.append(el('span',!['已完成','已取消'].includes(r.status)&&r.dueDate<localProjectDay()?'project-overdue':'hint','截止 '+r.dueDate))}
 if(!compact)for(const s of r.sources||[])projectSourceView(row,s);
 if(['claim','evidence'].includes(r.kind)&&r.assessment){row.append(el('p','hint',(r.kind==='claim'?'人工置信度：':'人工证据评级：')+r.assessment.rating+(r.assessment.basis!==projectModel.assessmentBasis(state,t,r)?' · 材料已变化，待复核':'')))}
 const actions=el('div','project-actions');if(['claim','evidence'].includes(r.kind))actions.append(btn('评估',()=>projectAssessmentEditor(t,r),'text-btn'));actions.append(btn('添加到画布',()=>projectPinEditor(t,q,r),'text-btn'));if(!['item','note'].includes(r.kind))actions.append(btn('编辑',()=>projectRecordEditor(t,q,r.kind,r),'text-btn'));
 actions.append(btn(['item','note'].includes(r.kind)?'解除关联':'删除',()=>projectDelete(t,{type:'record.delete',id:r.id},r.kind==='claim'?'删除此结论会解除它与证据的关联，证据和原资料仍保留。':'删除此项目记录，原始资料和其他问题的记录不受影响。',r.id),'text-btn'));row.append(actions);parent.append(row);
}
function showProjects(p){
 if(!projectModel){p.append(empty('项目组件未加载','请刷新页面后重试'));return}
 p.classList.add('project-page');const t=projectTopics().find(t=>t.id===projectPage),today=localProjectDay();
 if(!t){p.append(title('研究项目','围绕问题组织证据与行动',btn('新建研究项目',createProject,'primary')));const cards=el('div','cards');p.append(cards);for(const topic of projectTopics()){const d=projectData(topic),stats=projectModel.projectStats(state,topic,today),card=el('article','panel');card.append(btn(topic.title,()=>openProject(topic.id),'topic-title text-btn'),el('p','',d.questions.find(q=>q.kind==='question')?.text||'尚无研究问题'),el('p','hint',`${d.questions.length} 个问题 · ${stats.tasks} 项待办 · 已读 ${stats.read}/${stats.total}`));cards.append(card)}if(!cards.childNodes.length)cards.append(empty('还没有研究项目','从一个想解决的问题开始。'));return}
 if(whiteboardTarget)p.append(btn('返回研究白板',()=>{view='map';canvasOpen('')},'text-btn'));
 p.append(btn('‹ 全部项目',()=>openProject(''),'text-btn'),title(t.title,'',btn('项目提问',()=>askProject(t),'primary')));
 const nav=el('nav','project-tabs');nav.setAttribute('aria-label','项目页面');for(const [key,label]of [['overview','总览'],['questions','研究问题'],['sources','资料'],['tasks','任务'],['analysis','证据分析'],['canvas','画布联动'],['outputs','研究成果']]){const b=btn(label,()=>{projectTab=key;render()},projectTab===key?'primary':'outline');b.setAttribute('aria-current',projectTab===key?'page':'false');nav.append(b)}p.append(nav);
 const data=projectData(t),stats=projectModel.projectStats(state,t,today);
 if(projectTab==='overview'){
  const summary=el('section','panel');summary.append(el('h2','','核心研究问题'),el('p','',data.questions.find(q=>q.kind==='question')?.text||'请添加研究问题'));p.append(summary);
  const grid=el('div','project-metrics');for(const [label,value]of [...Object.entries(stats.questions),['未解决问题',stats.gaps],['待办任务',stats.tasks],['逾期任务',stats.overdue],['已读文献',stats.read+'/'+stats.total]]){const card=el('div','panel');card.append(el('strong','',String(value)),el('span','',label));grid.append(card)}p.append(grid);
  const gaps=block(p,'待推进的问题');for(const q of data.questions.filter(q=>q.status!=='已有结论').slice(0,8))gaps.append(btn(q.text,()=>{projectTab='questions';render();document.getElementById('project-question-'+q.id)?.scrollIntoView()},'text-btn'));
  const tasks=block(p,'下一步任务');for(const r of data.records.filter(r=>r.kind==='task'&&!['已完成','已取消'].includes(r.status)).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')).slice(0,5))renderProjectRecord(tasks,t,data.questions.find(q=>q.id===r.questionId),r,{compact:true});if(!stats.tasks)tasks.append(el('p','hint','暂无待办任务。可在研究问题下添加。'));
 }else if(projectTab==='questions'){
  for(const [kind,heading]of [['question','研究问题'],['gap','未解决问题']]){
   const section=el('section','panel'),head=el('div','detailhead');head.append(el('h2','',heading),btn('添加',()=>projectQuestionEditor(t,kind),'outline'));section.append(head);p.append(section);
   for(const q of data.questions.filter(q=>q.kind===kind)){
    const card=el('section','project-question');card.id='project-question-'+q.id;section.append(card);card.append(el('h3','',q.text),el('span','pill',q.status));
    const records=data.records.filter(r=>r.questionId===q.id),actions=el('div','project-actions');actions.append(btn('编辑问题',()=>projectQuestionEditor(t,q.kind,q),'text-btn'),btn('关联资料',()=>linkProjectSource(t,q),'text-btn'),btn('围绕此问题提问',()=>askProject(t,q),'text-btn'),btn('同步问题到画布',()=>projectPinEditor(t,q),'text-btn'));
    for(const kind of ['claim','evidence','task'])actions.append(btn('添加'+projectKinds[kind],()=>projectRecordEditor(t,q,kind),'outline'));
    actions.append(btn('删除问题',()=>projectDelete(t,{type:'question.delete',id:q.id,confirmed:true},`将删除此问题及其 ${records.length} 条项目记录。原文献、笔记和其他问题不受影响。`,q.id),'text-btn'));card.append(actions);
    for(const claim of records.filter(r=>r.kind==='claim')){const area=el('section','project-claim');renderProjectRecord(area,t,q,claim);const columns=el('div','project-evidence-columns');for(const stance of projectModel.STANCES){const col=el('section','project-evidence-column');col.append(el('h4','',stance));const matches=records.filter(r=>r.kind==='evidence'&&r.links.some(l=>l.claimId===claim.id&&l.stance===stance));for(const r of matches)renderProjectRecord(col,t,q,r);if(!matches.length)col.append(el('p','hint','暂无证据'));columns.append(col)}area.append(columns);card.append(area)}
    const pending=records.filter(r=>r.kind==='evidence'&&!r.links.length);if(pending.length){const group=block(card,'待分类证据');pending.forEach(r=>renderProjectRecord(group,t,q,r))}
    const others=records.filter(r=>['task','item','note'].includes(r.kind));if(others.length){const group=block(card,'资料与行动');others.forEach(r=>renderProjectRecord(group,t,q,r))}
   }
  }
 }else if(projectTab==='sources'){
  const ids=projectModel.projectItemIds(state,t);p.append(el('p','hint',`已读 ${stats.read}/${stats.total} 篇；同一文献跨问题只统计一次。`));for(const id of ids){const item=liveItems().find(i=>i.id===id),row=el('article','panel');row.append(btn(item.title,()=>openProjectSource({kind:'item',sourceId:id}),'text-btn'),btn(data.reading.find(r=>r.itemId===id)?.status||'未读',()=>projectReadingEditor(t,item),'outline'),oaControl(item));p.append(row)}
  const notes=new Map(data.records.filter(r=>r.kind==='note').map(r=>[r.sourceId,r]));for(const r of notes.values()){const row=el('article','panel');row.append(el('strong','','笔记'),btn(recordTitle(r),()=>openProjectSource(r),'text-btn'));p.append(row)}if(!ids.length&&!notes.size)p.append(empty('暂无关联资料','在研究问题下关联文献或笔记。'));
 }else if(projectTab==='analysis'){renderProjectAnalysis(p,t)}else if(projectTab==='canvas'){renderProjectCanvas(p,t)}else if(projectTab==='outputs'){renderProjectOutputs(p,t)}else{
  const filter=el('select');filter.setAttribute('aria-label','任务筛选');for(const [value,label]of [['all','全部任务'],['open','未完成'],['overdue','已逾期']])filter.add(new Option(label,value));filter.value=projectTaskFilter;filter.onchange=()=>{projectTaskFilter=filter.value;render()};p.append(filter);
  for(const status of projectModel.TASK_STATUSES){const section=block(p,status),records=data.records.filter(r=>r.kind==='task'&&r.status===status&&(projectTaskFilter==='all'||(!['已完成','已取消'].includes(r.status)&&(projectTaskFilter!=='overdue'||r.dueDate&&r.dueDate<today)))).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));for(const r of records){section.append(el('p','hint',data.questions.find(q=>q.id===r.questionId)?.text||''));renderProjectRecord(section,t,data.questions.find(q=>q.id===r.questionId),r)}if(!records.length)section.append(el('p','hint','暂无任务'))}
 }
}
function askProject(t,q){if(researchNavigationBlocked())return;researchFromTopic(t);draftProjectChat={id:t.id,questionId:q?.id||''};researchQuestion=q?.text||'';researchRefresh()}
function projectRequest(){const binding=researchConversation?researchConversation.projectBinding:draftProjectChat;return binding?{projectBinding:binding}:{}}
function saveProjectAnswer(turn,citations){
 const binding=researchConversation?.projectBinding,conversationId=researchConversation?.id,projects=projectTopics(),owner=sessionUser.id;
 if(!projects.length){notify('请先创建研究项目');return}
 let projectSelect,questionSelect;
 openEditor('选择保存位置与类型',f=>{
  if(owner!==sessionUser?.id)throw Error('账号已变化');const t=currentProject(f.get('project')),q=projectData(t).questions.find(q=>q.id===f.get('question'));if(!q)throw Error('请先添加研究问题');
  const kind=f.get('kind');if(['report','outline'].includes(kind)){const references=citations.map(c=>'来源：'+c.title+' · '+(safeURL(c.url||c.landingUrl)||'')+'（以对话中实际可用的来源范围为准）').join('\n\n');projectOutputEditor(t,kind,{title:t.title+(kind==='outline'?' · AI 综述提纲':' · AI 研究成果'),content:turn.answer.text+(references?'\n\n## 对话引用来源\n\n'+references:'')});return}
  projectRecordEditor(t,q,kind,null,{turn,citations,conversationId});
 });
 projectSelect=projectSelectField('project','研究项目',projects.map(t=>[t.id,t.title]),binding?.id||projects[0].id);questionSelect=projectSelectField('question','研究问题',[],'');
 const refresh=()=>{questionSelect.replaceChildren();for(const q of projectData(currentProject(projectSelect.value)).questions)questionSelect.add(new Option(q.text,q.id));if(projectSelect.value===binding?.id&&binding.questionId)questionSelect.value=binding.questionId};projectSelect.onchange=refresh;refresh();
 const kind=projectSelectField('kind','保存为',[...Object.entries(projectKinds).slice(0,3),['report','研究成果'],['outline','综述提纲']],'claim');if(!citations.length)kind.querySelector('option[value=evidence]').disabled=true;$('#saveEditor').textContent='继续核对内容与来源';
}

function projectAssessmentEditor(t,r){
 const claim=r.kind==='claim',a=r.assessment||{};
 projectEditor(claim?'评估结论置信度':'评估证据质量',t.id,t.id+':assessment:'+r.id,f=>({type:'assessment.save',id:r.id,rating:f.get('rating'),rationale:f.get('rationale').trim(),limitations:f.get('limitations').trim(),resolution:f.get('resolution').trim()}),()=>{
  $('#fields').append(el('p','wide hint','人工评估需说明研究设计、样本、偏倚、适用范围及来源独立性。等级不是统计概率，证据数量不会自动提高等级。'));
  projectSelectField('rating',claim?'置信度':'证据质量',(claim?projectModel.CONFIDENCE:projectModel.EVIDENCE_QUALITY).map(v=>[v,v]),a.rating||'未评估');
  const rationale=field('rationale','判断依据',a.rationale||'','textarea',true);rationale.required=true;rationale.maxLength=4000;
  field('limitations','局限与适用条件',a.limitations||'','textarea',true).maxLength=4000;
  field('resolution','分歧解释与待验证事项',a.resolution||'','textarea',true).maxLength=4000;
 });
}
function projectAnalysisPrompt(t,q){
 if(researchNavigationBlocked())return;askProject(t,q);
 researchQuestion='请分析当前研究'+(q?'问题':'项目')+'的证据。逐项列出结论及记录 ID、支持与反对证据、实际来源摘录与范围；比较研究对象、方法、样本、偏倚及适用条件，区分真正结果冲突与研究条件差异。识别重复来源及缺失证据。给出证据立场、质量和结论置信度的建议及理由，但不要把数量当作可靠性或概率。没有材料就明确无法判断。最后给出需人工确认的修改建议和下一步任务，不把建议描述成已保存的结果。';researchRefresh();
}
function renderProjectAnalysis(parent,t){
 const data=projectData(t);parent.append(el('p','hint','冲突提示依据已有立场关系；它表示需要复核，不代表已经证明结论矛盾。AI 建议经核对后可保存为结论或任务，评级与立场由你确认。'),btn('AI 分析项目证据',()=>projectAnalysisPrompt(t),'primary'));
 for(const q of data.questions){const section=block(parent,q.text);section.append(btn('AI 分析此问题',()=>projectAnalysisPrompt(t,q),'outline'));const claims=data.records.filter(r=>r.questionId===q.id&&r.kind==='claim');if(!claims.length)section.append(el('p','hint','暂无结论，可先在研究问题下记录结论与证据。'));
  for(const c of claims){const a=projectModel.evidenceAnalysis(state,t,c),card=el('article','project-record');card.append(el('h3','',c.text),el('p','',`人工置信度：${c.assessment?.rating||'未评估'}${a.assessmentStale?' · 材料已变化，待复核':''}`));for(const w of a.warnings)card.append(el('p','project-warning',w));if(!a.warnings.length)card.append(el('p','hint','未发现规则可识别的缺口；仍需人工核对研究质量。'));
   if(c.assessment){for(const [label,key]of [['判断依据','rationale'],['局限','limitations'],['分歧解释','resolution']])if(c.assessment[key])card.append(el('p','',label+'：'+c.assessment[key]))}
   card.append(btn('评估结论',()=>projectAssessmentEditor(t,c),'outline'));for(const stance of projectModel.STANCES){if(!a.groups[stance].length)continue;const group=block(card,stance);for(const e of a.groups[stance])renderProjectRecord(group,t,q,e)}section.append(card);
  }
 }
}
function projectPinEditor(t,q,r){
 whiteboardTarget=null;whiteboardPendingSource={kind:'project',projectId:t.id,...(r?{recordId:r.id}:{questionId:q.id})};view='map';canvasOpen('');
}

function openProjectReference(node){const r=projectModel.resolveProjectReference(state,node);if(!r||r.missing){notify(r?.label||'引用不可用');return}openProject(r.topic.id);projectTab='questions';render();setTimeout(()=>document.getElementById('project-question-'+r.questionId)?.scrollIntoView({block:'start'}),80)}
function projectCanvasPreview(node){const r=projectModel.resolveProjectReference(state,node),box=el('div','project-canvas-reference');box.append(el('span','pill','研究项目引用'),el('p','',r?.label||'引用不可用'));if(r&&!r.missing){box.append(el('small','hint',r.topic.title),btn('打开原研究记录',event=>{event.stopPropagation();openProjectReference(node)},'text-btn'));if(r.target.status)box.append(el('span','pill',r.target.status))}else box.append(el('small','hint','保留位置与连接，可删除此引用。'));return box}
function renderProjectCanvas(parent,t){
 parent.append(el('p','hint','将研究问题或记录加入白板，核对后共享摘要。'));
 for(const q of projectData(t).questions){const row=el('article','panel');row.append(el('h3','',q.text),btn('添加到白板',()=>projectPinEditor(t,q),'outline'));parent.append(row)}
 const section=block(parent,'已关联白板'),message=el('p','hint','正在读取关联…');section.append(message);const owner=sessionUser?.id;
 const load=async()=>{try{const result=await api('/api/canvases/research-links?projectId='+encodeURIComponent(t.id));if(!section.isConnected||sessionUser?.id!==owner)return;message.remove();const grouped=new Map();for(const link of result.links){if(!grouped.has(link.boardId))grouped.set(link.boardId,{...link,count:0});grouped.get(link.boardId).count++}for(const link of grouped.values()){const row=el('article','project-record');row.append(btn(link.title,()=>{whiteboardTarget=link.boardId;view='map';canvasOpen('')},'text-btn'),el('span','hint',link.count+' 条研究记录'));section.append(row)}if(!grouped.size)section.append(el('p','hint','尚未关联白板。'))}catch(error){if(section.isConnected){message.textContent=error.message;section.append(btn('重试',()=>{section.querySelectorAll('button').forEach(b=>b.remove());void load()},'text-btn'))}}};void load();
}

function projectOutputEditor(t,kind,existing=null){
 const key=t.id+':output:'+kind,id=projectDraftId(key),generated=existing?.content||projectModel.projectDocument(state,t,kind);
 if(generated.length>100000){notify('成果超过单版本 10 万字上限，请精简项目记录后重试',true);return}
 projectEditor('核对并保存'+(kind==='outline'?'综述提纲':'研究成果')+'新版本',t.id,key,f=>({type:'output.save',id,kind,title:f.get('title').trim(),content:f.get('content').trim(),sourceOutputId:existing?.id||''}),()=>{
  $('#fields').append(el('p','wide hint','文稿已按当前记录生成，可修改后保存。保存为独立版本；项目后续变化会提示重新核对，不会改写历史版本。'));
  const title=field('title','成果标题',existing?.title||t.title+(kind==='outline'?' · 综述提纲':' · 研究成果'));title.required=true;title.maxLength=300;
  const content=field('content','成果正文（Markdown）',generated,'textarea',true);content.required=true;content.maxLength=100000;content.rows=18;
 });
}
function renderProjectOutputs(parent,t){
 const data=projectData(t),actions=el('div','project-actions');actions.append(btn('生成研究成果',()=>projectOutputEditor(t,'report'),'primary'),btn('生成综述提纲',()=>projectOutputEditor(t,'outline'),'outline'),btn('AI 协助综述',()=>{if(researchNavigationBlocked())return;askProject(t);researchQuestion='基于当前项目的研究问题、结论和可核对来源，拟定综述提纲与论证顺序。分开呈现支持与反对证据，保留来源标题和链接，标明摘要、全文摘录与用户判断的区别。明确研究空白和待补充章节。不要编造文献、方法细节或将提纲当成已完成综述。';researchRefresh()},'outline'));parent.append(actions,el('p','hint','自动生成的初稿依据项目记录组织；AI 可进一步辅助论证。保存版本后可导出 Markdown 或含来源的 JSON。'));
 const basis=projectModel.projectBasis(state,t);for(const output of [...data.outputs].reverse()){const box=el('article','panel');box.append(el('h3','',output.title),el('p','hint',new Date(output.createdAt).toLocaleString()+' · '+(output.basis===basis?'基于当前项目记录':'项目材料已变化，旧版本供追溯')));const details=el('details');details.append(el('summary','','查看全文'),el('pre','project-output-preview',output.content));box.append(details);const actions=el('div','project-actions'),name=output.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,120)||'研究成果';actions.append(btn('查看研究依据',()=>{projectTab='questions';render()},'text-btn'),btn('导出 Markdown',()=>canvasDownload(name+'.md',output.content,'text/markdown'),'outline'),btn('导出 JSON',()=>canvasDownload(name+'.json',JSON.stringify({projectId:t.id,...output},null,2),'application/json'),'outline'),btn('复制为新版本',()=>projectOutputEditor(t,output.kind,output),'text-btn'),btn('删除版本',()=>projectDelete(t,{type:'output.delete',id:output.id,confirmed:true},'仅删除此成果版本，不影响项目记录。',output.id),'text-btn'));box.append(actions);parent.append(box)}if(!data.outputs.length)parent.append(empty('尚无成果版本','生成初稿，核对引用与结论后保存。'));
}

function projectCanvasSignature(node){const r=projectModel?.resolveProjectReference(state,node);return r?[r.label,r.topic?.title,r.target?.status,r.missing]:null}

function projectExcerptEditor(attachment,excerpt){
 if(busy||sessionExpired)return;
 const item=liveItems().find(i=>i.attachments?.some(a=>a.id===attachment.id)),choices=projectTopics().flatMap(t=>projectData(t).questions.filter(q=>q.kind==='question').map(q=>({t,q})));
 if(!item)return notify('请先将原文件保存到文献库',true);
 if(!choices.length)return notify('请先创建包含研究问题的项目',true);
 if(!excerpt?.text?.trim()||excerpt.text.length>2000)return notify('请选择不超过 2000 字的摘录',true);
 openEditor('选择摘录所属研究问题',async form=>{const choice=choices[Number(form.get('target'))];if(!choice)throw Error('请选择研究问题');const {t,q}=choice,id=uid();
  projectEditor('保存 PDF 摘录为证据',t.id,t.id+':excerpt:'+id,f=>({type:'record.save',record:{id,questionId:q.id,kind:'evidence',text:f.get('text').trim(),links:[]},source:{kind:'attachment',sourceId:item.id,attachmentId:attachment.id,page:excerpt.page,quote:excerpt.text}}),()=>{field('text','这条证据支持什么具体论述？','','textarea',true).required=true;$('#fields').append(el('p','wide hint',item.title+' · 第 '+excerpt.page+' 页 · 用户选取的摘录'),el('blockquote','wide',excerpt.text))});
 });
 projectSelectField('target','研究项目与问题',choices.map(({t,q},i)=>[String(i),t.title+' · '+q.text]),'0');
}
