export function createProjectRecords(host,ports){
function localProjectDay(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function recordTitle(r){if(r.kind==='item')return host.liveItems().find(i=>i.id===r.sourceId)?.title||r.text;if(r.kind==='note')return host.workspace.data.notes?.find(n=>n.id===r.sourceId)?.body?.split('\n').find(l=>l.trim())||r.text;return r.text}
function renderProjectRecord(parent,t,q,r,{compact=false}={}){
 const row=host.el('article','project-record');row.dataset.recordId=r.id;row.append(host.el('strong','',host.projectKinds[r.kind]));
 if(['item','note'].includes(r.kind)){row.append(host.btn(recordTitle(r),()=>host.openProjectSource(r),'text-btn'));if(r.kind==='item'){const item=host.liveItems().find(i=>i.id===r.sourceId);if(item)row.append(host.oaControl(item),host.btn(host.projectData(t).reading.find(s=>s.itemId===item.id)?.status||'未读',()=>ports.projectReadingEditor(t,item),'outline'));else row.append(host.el('span','hint','原资料不可用'))}}else row.append(host.el('p','project-record-text',r.text));
 if(r.kind==='task'){row.append(host.el('span','pill',r.status));if(r.dueDate)row.append(host.el('span',!['已完成','已取消'].includes(r.status)&&r.dueDate<localProjectDay()?'project-overdue':'hint','截止 '+r.dueDate))}
 if(!compact)for(const s of r.sources||[])host.projectSourceView(row,s);
 if(['claim','evidence'].includes(r.kind)&&r.assessment){row.append(host.el('p','hint',(r.kind==='claim'?'人工置信度：':'人工证据评级：')+r.assessment.rating+(r.assessment.basis!==host.projectModel.assessmentBasis(host.workspace.data,t,r)?' · 材料已变化，待复核':'')))}
 const actions=host.el('div','project-actions');if(['claim','evidence'].includes(r.kind))actions.append(host.btn('评估',()=>ports.projectAssessmentEditor(t,r),'text-btn'));actions.append(host.btn('添加到画布',()=>ports.projectPinEditor(t,q,r),'text-btn'));if(!['item','note'].includes(r.kind))actions.append(host.btn('编辑',()=>host.projectRecordEditor(t,q,r.kind,r),'text-btn'));
 actions.append(host.btn(['item','note'].includes(r.kind)?'解除关联':'删除',()=>ports.projectDelete(t,{type:'record.delete',id:r.id},r.kind==='claim'?'删除此结论会解除它与证据的关联，证据和原资料仍保留。':'删除此项目记录，原始资料和其他问题的记录不受影响。',r.id),'text-btn'));row.append(actions);parent.append(row);
}
return {localProjectDay,recordTitle,renderProjectRecord};
}
