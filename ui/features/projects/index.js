import {createProjectHome} from './home.js';
import {createProjectOutputs} from './outputs.js';
import {createProjectCanvas} from './canvas.js';
import {createProjectAnalysis} from './analysis.js';
import {createProjectRecords} from './records.js';
import {createProjectEditors} from './editors.js';
// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
const {renderProjectOutputs}=createProjectOutputs(host,{get askProject(){return askProject},get projectDelete(){return projectDelete}});
const {projectPinEditor,openProjectReference,projectCanvasPreview,renderProjectCanvas,projectCanvasSignature}=createProjectCanvas(host,{});
const {askProject,projectAnalysisPrompt,renderProjectAnalysis}=createProjectAnalysis(host,{get renderProjectRecord(){return renderProjectRecord},get projectAssessmentEditor(){return projectAssessmentEditor}});
const {localProjectDay,recordTitle,renderProjectRecord,disposeRecords}=createProjectRecords(host,{get projectDelete(){return projectDelete},get projectReadingEditor(){return projectReadingEditor},get projectAssessmentEditor(){return projectAssessmentEditor},get projectPinEditor(){return projectPinEditor}});
const {createProject,projectQuestionEditor,projectDelete,linkProjectSource,projectReadingEditor,projectAssessmentEditor}=createProjectEditors(host,{});

const {renderDirectory,renderHeader,renderOverview}=createProjectHome(host,{get createProject(){return createProject},get askProject(){return askProject},get renderProjectRecord(){return renderProjectRecord}});

function showProjects(p){
 disposeRecords();
 if(!host.projectModel){p.append(host.empty('项目组件未加载','请刷新页面后重试'));return}
 p.classList.add('project-page');const t=host.projectTopics().find(t=>t.id===host.projectPage),today=localProjectDay();
 if(!t){renderDirectory(p,today);return}
 renderHeader(p,t);
 const data=host.projectData(t),stats=host.projectModel.projectStats(host.workspace.data,t,today);
 if(host.projectTab==='overview'){
  renderOverview(p,t,data,stats);
 }else if(host.projectTab==='questions'){
  for(const [kind,heading]of [['question','研究问题'],['gap','未解决问题']]){
   const section=host.el('section','panel'),head=host.el('div','detailhead');head.append(host.el('h2','',heading),host.btn('添加',()=>projectQuestionEditor(t,kind),'outline'));section.append(head);p.append(section);
   for(const q of data.questions.filter(q=>q.kind===kind)){
    const card=host.el('section','project-question');card.id='project-question-'+q.id;section.append(card);card.append(host.el('h3','',q.text),host.el('span','pill',q.status));
    const records=data.records.filter(r=>r.questionId===q.id),actions=host.el('div','project-actions');actions.append(host.btn('编辑问题',()=>projectQuestionEditor(t,q.kind,q),'text-btn'),host.btn('关联资料',()=>linkProjectSource(t,q),'text-btn'),host.btn('围绕此问题提问',()=>askProject(t,q),'text-btn'),host.btn('同步问题到画布',()=>projectPinEditor(t,q),'text-btn'));
    for(const kind of ['claim','evidence','task'])actions.append(host.btn('添加'+host.projectKinds[kind],()=>host.projectRecordEditor(t,q,kind),'outline'));
    actions.append(host.btn('删除问题',()=>projectDelete(t,{type:'question.delete',id:q.id,confirmed:true},`将删除此问题及其 ${records.length} 条项目记录。原文献、笔记和其他问题不受影响。`,q.id),'text-btn'));card.append(actions);
    for(const claim of records.filter(r=>r.kind==='claim')){const area=host.el('section','project-claim');renderProjectRecord(area,t,q,claim);const columns=host.el('div','project-evidence-columns');for(const stance of host.projectModel.STANCES){const col=host.el('section','project-evidence-column');col.append(host.el('h4','',stance));const matches=records.filter(r=>r.kind==='evidence'&&r.links.some(l=>l.claimId===claim.id&&l.stance===stance));for(const r of matches)renderProjectRecord(col,t,q,r);if(!matches.length)col.append(host.el('p','hint','暂无证据'));columns.append(col)}area.append(columns);card.append(area)}
    const pending=records.filter(r=>r.kind==='evidence'&&!r.links.length);if(pending.length){const group=host.block(card,'待分类证据');pending.forEach(r=>renderProjectRecord(group,t,q,r))}
    const others=records.filter(r=>['task','item','note'].includes(r.kind));if(others.length){const group=host.block(card,'资料与行动');others.forEach(r=>renderProjectRecord(group,t,q,r))}
   }
  }
 }else if(host.projectTab==='sources'){
  const ids=host.projectModel.projectItemIds(host.workspace.data,t);p.append(host.el('p','hint',`已读 ${stats.read}/${stats.total} 篇；同一文献跨问题只统计一次。`));for(const id of ids){const item=host.liveItems().find(i=>i.id===id),row=host.el('article','panel');row.append(host.btn(item.title,()=>host.openProjectSource({kind:'item',sourceId:id}),'text-btn'),host.btn(data.reading.find(r=>r.itemId===id)?.status||'未读',()=>projectReadingEditor(t,item),'outline'),host.oaControl(item));p.append(row)}
  const notes=new Map(data.records.filter(r=>r.kind==='note').map(r=>[r.sourceId,r]));for(const r of notes.values()){const row=host.el('article','panel');row.append(host.el('strong','','笔记'),host.btn(recordTitle(r),()=>host.openProjectSource(r),'text-btn'));p.append(row)}if(!ids.length&&!notes.size)p.append(host.empty('暂无关联资料','在研究问题下关联文献或笔记。'));
 }else if(host.projectTab==='analysis'){renderProjectAnalysis(p,t)}else if(host.projectTab==='canvas'){renderProjectCanvas(p,t)}else if(host.projectTab==='outputs'){renderProjectOutputs(p,t)}else{
  const filter=host.el('select');filter.setAttribute('aria-label','任务筛选');for(const [value,label]of [['all','全部任务'],['open','未完成'],['overdue','已逾期']])filter.add(new Option(label,value));filter.value=host.projectTaskFilter;filter.onchange=()=>{host.projectTaskFilter=filter.value;host.render()};p.append(filter);
  for(const status of host.projectModel.TASK_STATUSES){const section=host.block(p,status),records=data.records.filter(r=>r.kind==='task'&&r.status===status&&(host.projectTaskFilter==='all'||(!['已完成','已取消'].includes(r.status)&&(host.projectTaskFilter!=='overdue'||r.dueDate&&r.dueDate<today)))).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));for(const r of records){section.append(host.el('p','hint',data.questions.find(q=>q.id===r.questionId)?.text||''));renderProjectRecord(section,t,data.questions.find(q=>q.id===r.questionId),r)}if(!records.length)section.append(host.el('p','hint','暂无任务'))}
 }
}

return {showProjects};
}
