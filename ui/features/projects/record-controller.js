import {createProjectSourcePreview} from './SourcePreview.jsx';
import {createProjectSourceCards} from './SourceCard.jsx';
// Explicit runtime ports keep this component independently testable.
export function createProjectRecordController(runtime){
let sourceNavigation=0;
const sourcePreview=createProjectSourcePreview(runtime);
async function openProjectSource(r){
 const token=++sourceNavigation,owner=runtime.session.user?.id,epoch=runtime.session.epoch;
 const current=()=>token===sourceNavigation&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 if(!current())return false;
 if(r.kind==='note'){
  if(!runtime.workspace.data.notes?.some(note=>note.id===r.sourceId&&!note.deletedAt)){runtime.notify('原笔记已移除');return false}
  const previous=runtime.route.view;runtime.route.view='notes';
  try{const opened=await runtime.switchNote(r.sourceId,{render:false});if(!current()||runtime.route.view!=='notes')return false;if(!opened){runtime.route.view=previous;return false}runtime.render();return true}
  catch(error){if(current()&&runtime.route.view==='notes'){runtime.route.view=previous;runtime.notify(error.message||'打开笔记失败',true)}return false}
 }
 if(!runtime.liveItems().some(item=>item.id===r.sourceId)){runtime.notify('原资料已移除');return false}
 runtime.route.view='library';runtime.route.collection='all';runtime.route.query='';runtime.route.tag='';runtime.route.selected=r.sourceId;runtime.route.detailTab='reading';runtime.render();return true;
}
const {projectSourceView}=createProjectSourceCards(runtime,openProjectSource);
function projectRecordEditor(t,q,kind,existing=null,ai=null){
 const data=runtime.projectData(t),id=existing?.id||runtime.projectDraftId(t.id+':record:'+(ai?.turn.id||q.id+':'+kind)),claims=data.records.filter(r=>r.kind==='claim'&&r.questionId===q.id);
 const sources=ai?(ai.citations||[]).map(c=>({key:'citation:'+c.number,label:c.title,selection:{kind:'citation',conversationId:ai.conversationId,turnId:ai.turn.id,number:c.number},text:[c.abstract,c.webExcerpt,c.quote,...(c.passages||[]).map(p=>p.excerpt)].filter(Boolean).join('\n\n')})):[...runtime.liveItems().map(i=>({key:'item:'+i.id,label:i.title,selection:{kind:'item',sourceId:i.id},text:i.abstract||''})),...(runtime.workspace.data.notes||[]).map(n=>({key:'note:'+n.id,label:runtime.noteTitle(n.body),selection:{kind:'note',sourceId:n.id},text:n.body}))];
 let readLinks=()=>[],sourceSelect,quoteInput,preview;
 runtime.projectEditor(existing?'编辑'+runtime.projectKinds[kind]:'保存'+runtime.projectKinds[kind],t.id,t.id+':record:'+(existing?.id||ai?.turn.id||q.id+':'+kind),f=>{
  const record={id,questionId:q.id,kind,text:f.get('text').trim()};
  if(kind==='task'){record.status=f.get('status');record.dueDate=f.get('dueDate')}
  if(kind==='evidence')record.links=readLinks();
  const selected=sources.find(s=>s.key===f.get('source'));
  if(kind==='evidence'&&!selected&&!existing?.sources?.length)throw Error('证据必须选择来源');
  return {type:'record.save',record,...(selected?{source:{...selected.selection,quote:f.get('quote')||''}}:{})};
 },()=>{
  const input=runtime.field('text',kind==='evidence'?'这条证据支持什么具体论述？':'内容',existing?.text||ai?.turn.answer.text||'','textarea',true);input.required=true;input.maxLength=30000;
  if(kind==='task'){runtime.projectSelectField('status','任务状态',runtime.projectModel.TASK_STATUSES.map(s=>[s,s]),existing?.status||'待办');runtime.field('dueDate','截止日期（选填）',existing?.dueDate||'','date')}
  if(kind==='evidence'||ai?.citations.length){
   sourceSelect=runtime.projectSelectField('source',existing?.sources?.length?'来源（不替换则保留原快照）':'选择来源',[['',existing?.sources?.length?'保留原来源快照':'请选择来源'],...sources.map(s=>[s.key,s.label])],'');
   preview=sourcePreview(runtime.$('#fields'));
   quoteInput=runtime.field('quote','选择后粘贴准确摘录（最多 2000 字，可留空保存元数据）','','textarea',true);quoteInput.maxLength=2000;
   sourceSelect.onchange=()=>{const selected=sources.find(s=>s.key===sourceSelect.value);if(!preview.update(selected))return;quoteInput.value='';quoteInput.disabled=!selected};sourceSelect.onchange();
   if(existing)for(const s of existing.sources||[])projectSourceView(runtime.$('#fields'),s);
  }
  if(kind==='evidence'){
   const area=runtime.el('fieldset','wide project-stance-fields');area.append(runtime.el('legend','','针对结论的立场'));const selects=[];
   for(const claim of claims){const select=runtime.projectSelectField('stance:'+claim.id,claim.text,['不关联',...runtime.projectModel.STANCES].map(value=>[value,value]),existing?.links?.find(link=>link.claimId===claim.id)?.stance||'不关联',area);selects.push([claim.id,select])}
   if(!claims.length)area.append(runtime.el('p','hint','尚无结论，证据将保留在“待分类”。建立结论后可编辑关联。'));runtime.$('#fields').append(area);readLinks=()=>selects.filter(([,s])=>s.value!=='不关联').map(([claimId,s])=>({claimId,stance:s.value}));
  }
 });
}
function saveProjectAnswer(turn,citations){
 const binding=runtime.researchState.researchConversation?.projectBinding,conversationId=runtime.researchState.researchConversation?.id,projects=runtime.projectTopics(),owner=runtime.session.user.id;
 if(!projects.length){runtime.notify('请先创建研究项目');return}
 let projectSelect,questionSelect;
 runtime.openEditor('选择保存位置与类型',f=>{
  if(owner!==runtime.session.user?.id)throw Error('账号已变化');const t=runtime.currentProject(f.get('project')),q=runtime.projectData(t).questions.find(q=>q.id===f.get('question'));if(!q)throw Error('请先添加研究问题');
  const kind=f.get('kind');if(['report','outline'].includes(kind)){const references=citations.map(c=>'来源：'+c.title+' · '+(runtime.safeURL(c.url||c.landingUrl)||'')+'（以对话中实际可用的来源范围为准）').join('\n\n');projectOutputEditor(t,kind,{title:t.title+(kind==='outline'?' · AI 综述提纲':' · AI 研究成果'),content:turn.answer.text+(references?'\n\n## 对话引用来源\n\n'+references:'')});return}
  projectRecordEditor(t,q,kind,null,{turn,citations,conversationId});
 });
 projectSelect=runtime.projectSelectField('project','研究项目',projects.map(t=>[t.id,t.title]),binding?.id||projects[0].id);questionSelect=runtime.projectSelectField('question','研究问题',[],'');
 const refresh=()=>{const questions=runtime.projectData(runtime.currentProject(projectSelect.value)).questions,selected=projectSelect.value===binding?.id&&binding.questionId?binding.questionId:questions[0]?.id||'';runtime.updateSelectOptions(questionSelect,questions.map(question=>[question.id,question.text]),selected)};projectSelect.onchange=refresh;refresh();
 const kind=runtime.projectSelectField('kind','保存为',[...Object.entries(runtime.projectKinds).slice(0,3),['report','研究成果'],['outline','综述提纲']],'claim');if(!citations.length)kind.querySelector('option[value=evidence]').disabled=true;runtime.$('#saveEditor').textContent='继续核对内容与来源';
}
function projectOutputEditor(t,kind,existing=null){
 const key=t.id+':output:'+kind,id=runtime.projectDraftId(key),generated=existing?.content||runtime.projectModel.projectDocument(runtime.workspace.data,t,kind);
 if(generated.length>100000){runtime.notify('成果超过单版本 10 万字上限，请精简项目记录后重试',true);return}
 runtime.projectEditor('核对并保存'+(kind==='outline'?'综述提纲':'研究成果')+'新版本',t.id,key,f=>({type:'output.save',id,kind,title:f.get('title').trim(),content:f.get('content').trim(),sourceOutputId:existing?.id||''}),()=>{
  runtime.$('#fields').append(runtime.el('p','wide hint','文稿已按当前记录生成，可修改后保存。保存为独立版本；项目后续变化会提示重新核对，不会改写历史版本。'));
  const title=runtime.field('title','成果标题',existing?.title||t.title+(kind==='outline'?' · 综述提纲':' · 研究成果'));title.required=true;title.maxLength=300;
  const content=runtime.field('content','成果正文（Markdown）',generated,'textarea',true);content.required=true;content.maxLength=100000;content.rows=18;
 });
}
return {openProjectSource,projectSourceView,projectRecordEditor,saveProjectAnswer,projectOutputEditor};
}
