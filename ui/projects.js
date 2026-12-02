// Project UI is bundled by sync-ui.mjs; shared contracts are loaded before init.
let projectPage='',draftProjectChat=null,projectTab='overview',projectModel=null;
const projectStatuses=['未开始','研究中','已有结论','仍有争议'];
const projectKinds={claim:'结论',evidence:'证据',task:'下一步任务',item:'文献',note:'笔记'};
const projectLevelLabels={metadata:'仅元数据',abstract:'摘要',fulltext_passages:'全文摘录',webpage:'网页摘录',user_note:'用户笔记',legacy:'历史来源（范围未记录）'};
function projectSelectField(name,label,options,value){const input=selectField(name,label,options,value);input.setAttribute('aria-label',label);return input}
function projectDraftId(key){const k='knowhow-project-id:'+sessionUser.id+':'+key;try{const old=sessionStorage.getItem(k);if(old)return old;const id=uid();sessionStorage.setItem(k,id);return id}catch{return uid()}}
function projectData(t){return projectModel.projectData(t)}
function projectTopics(){return state.topics.filter(t=>t.project||(!t.parentId&&(!t.canvasKind||t.canvasKind==='topic')&&!t.canvasSourceKind&&!t.canvasNoteId&&!t.canvasText&&!isCanvasShape(t)))}
function currentProject(id){const t=projectTopics().find(t=>t.id===id);if(!t)throw Error('项目已移除');return t}
function openProject(id){if(projectPage!==id)projectTab='overview';projectPage=id;view='topics';render()}
function localProjectDay(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function recordTitle(r){if(r.kind==='item')return liveItems().find(i=>i.id===r.sourceId)?.title||r.text;if(r.kind==='note')return state.notes?.find(n=>n.id===r.sourceId)?.body?.split('\n').find(l=>l.trim())||r.text;return r.text}
function openProjectSource(r){if(r.kind==='note'){if(!state.notes?.some(n=>n.id===r.sourceId)){notify('原笔记已移除');return}view='notes';void switchNote(r.sourceId).then(()=>render());return}if(!liveItems().some(i=>i.id===r.sourceId)){notify('原资料已移除');return}view='library';collection='all';query='';tag='';selected=r.sourceId;detailTab='reading';render()}
function projectSourceView(parent,source){
 const box=el('div','project-source');box.append(el('span','pill',projectLevelLabels[source.level]||projectLevelLabels.legacy),el('span','hint',projectModel.sourceStatus(state,source)));
 if(source.quote)box.append(el('blockquote','',source.quote));if(source.locator)box.append(el('p','hint',source.locator));
 const url=safeURL(source.url);if(url){const a=el('a','text-btn',source.title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';box.append(a)}else box.append(el('span','',source.title));
 if(['item','note'].includes(source.kind)&&source.sourceId)box.append(btn('查看原资料',()=>openProjectSource({kind:source.kind,sourceId:source.sourceId}),'text-btn'));parent.append(box);
}
// A form keeps its original revision and stable request ID until success or explicit refresh.
function projectEditor(titleText,projectId,key,makeOperation,fill){
 const owner=sessionUser.id,epoch=sessionEpoch,storageKey='knowhow-project-draft:'+owner+':'+key;let expectedRevision=revision,receipt=null,saving=false,errorBox,reloadButton,retryButton;
 const current=()=>owner===sessionUser?.id&&epoch===sessionEpoch&&!sessionExpired&&editing===submit&&$('#editor').open;
 const stash=()=>{if(!current()||saving)return;try{sessionStorage.setItem(storageKey,JSON.stringify({revision:expectedRevision,receipt,values:[...$('#fields').querySelectorAll('[name]')].map(i=>[i.name,i.value])}))}catch{}};
 const adopt=d=>{if(!d?.state||!Number.isSafeInteger(d.revision)||!workspaceResponseCanAdvance(d))throw Error('保存结果未确认');state=d.state;revision=d.revision;libraryUndoStack=[];libraryRedoStack=[]};
 const freeze=value=>{for(const i of $('#fields').querySelectorAll('input,textarea,select,button'))i.disabled=value;$('#saveEditor').disabled=value;$('#cancelEditor').disabled=value};
 const finish=()=>{try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}$('#editor').close();if(projectId)projectPage=projectId;render();notify('项目已保存')};
 async function send(payload){
  if(!current()||saving||busy)return; if(canvasGeometryStatus().pending){throw Error('请先完成画布位置保存，再保存项目')}
  saving=true;freeze(true);lock(true);errorBox.textContent='';
  try{const d=await api('/api/projects/'+encodeURIComponent(projectId),{method:'PATCH',body:JSON.stringify(payload)});if(!current())return;adopt(d);finish()}
  catch(error){if(current()){if([400,404,410,413].includes(error.status))receipt=null;errorBox.textContent=error.message;reloadButton.hidden=false;retryButton.hidden=!receipt;}}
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
 const actions=el('div','project-actions');if(!['item','note'].includes(r.kind))actions.append(btn('编辑',()=>projectRecordEditor(t,q,r.kind,r),'text-btn'));
 actions.append(btn(['item','note'].includes(r.kind)?'解除关联':'删除',()=>projectDelete(t,{type:'record.delete',id:r.id},r.kind==='claim'?'删除此结论会解除它与证据的关联，证据和原资料仍保留。':'删除此项目记录，原始资料和其他问题的记录不受影响。',r.id),'text-btn'));row.append(actions);parent.append(row);
}
function showProjects(p){
 if(!projectModel){p.append(empty('项目组件未加载','请刷新页面后重试'));return}
 p.classList.add('project-page');const t=projectTopics().find(t=>t.id===projectPage),today=localProjectDay();
 if(!t){p.append(title('研究项目','围绕问题组织证据与行动',btn('新建研究项目',createProject,'primary')));const cards=el('div','cards');p.append(cards);for(const topic of projectTopics()){const d=projectData(topic),stats=projectModel.projectStats(state,topic,today),card=el('article','panel');card.append(btn(topic.title,()=>openProject(topic.id),'topic-title text-btn'),el('p','',d.questions.find(q=>q.kind==='question')?.text||'尚无研究问题'),el('p','hint',`${d.questions.length} 个问题 · ${stats.tasks} 项待办 · 已读 ${stats.read}/${stats.total}`));cards.append(card)}if(!cards.childNodes.length)cards.append(empty('还没有研究项目','从一个想解决的问题开始。'));return}
 p.append(btn('‹ 全部项目',()=>openProject(''),'text-btn'),title(t.title,'',btn('项目提问',()=>askProject(t),'primary')));
 const nav=el('nav','project-tabs');nav.setAttribute('aria-label','项目页面');for(const [key,label]of [['overview','总览'],['questions','研究问题'],['sources','资料'],['tasks','任务']]){const b=btn(label,()=>{projectTab=key;render()},projectTab===key?'primary':'outline');b.setAttribute('aria-current',projectTab===key?'page':'false');nav.append(b)}p.append(nav);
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
    const records=data.records.filter(r=>r.questionId===q.id),actions=el('div','project-actions');actions.append(btn('编辑问题',()=>projectQuestionEditor(t,q.kind,q),'text-btn'),btn('关联资料',()=>linkProjectSource(t,q),'text-btn'),btn('围绕此问题提问',()=>askProject(t,q),'text-btn'));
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
 }else{
  for(const status of projectModel.TASK_STATUSES){const section=block(p,status),records=data.records.filter(r=>r.kind==='task'&&r.status===status).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));for(const r of records){section.append(el('p','hint',data.questions.find(q=>q.id===r.questionId)?.text||''));renderProjectRecord(section,t,data.questions.find(q=>q.id===r.questionId),r)}if(!records.length)section.append(el('p','hint','暂无任务'))}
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
  projectRecordEditor(t,q,f.get('kind'),null,{turn,citations,conversationId});
 });
 projectSelect=projectSelectField('project','研究项目',projects.map(t=>[t.id,t.title]),binding?.id||projects[0].id);questionSelect=projectSelectField('question','研究问题',[],'');
 const refresh=()=>{questionSelect.replaceChildren();for(const q of projectData(currentProject(projectSelect.value)).questions)questionSelect.add(new Option(q.text,q.id));if(projectSelect.value===binding?.id&&binding.questionId)questionSelect.value=binding.questionId};projectSelect.onchange=refresh;refresh();
 const kind=projectSelectField('kind','保存为',Object.entries(projectKinds).slice(0,3),'claim');if(!citations.length)kind.querySelector('option[value=evidence]').disabled=true;$('#saveEditor').textContent='继续核对内容与来源';
}
