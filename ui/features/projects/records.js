import {renderRecordCard,disposeRecordCard} from './RecordCard.jsx';
export function createProjectRecords(host,ports){
 const views=new Set();
 const observer=new MutationObserver(()=>{for(const view of views){if(view.row.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
 function localProjectDay(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
 function recordTitle(r){if(r.kind==='item')return host.liveItems().find(i=>i.id===r.sourceId)?.title||r.text;if(r.kind==='note')return host.workspace.data.notes?.find(n=>n.id===r.sourceId&&!n.deletedAt)?.body?.split('\n').find(l=>l.trim())||r.text;return r.text}
 function disposeRecords(){for(const view of [...views])view.dispose()}
 function renderProjectRecord(parent,t,q,r,{compact=false}={}){
  const row=host.el('article','project-record');row.dataset.recordId=r.id;parent.append(row);
  const owner=host.session.user?.id,epoch=host.session.epoch,page=host.projectPage,tab=host.projectTab;
  let disposed=false;
  const current=()=>!disposed&&row.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab===tab;
  const view={row,connected:row.isConnected,dispose(){if(disposed)return;disposed=true;views.delete(view);disposeRecordCard(row);if(!views.size)observer.disconnect()}};
  if(!views.size)observer.observe(document.body,{childList:true,subtree:true});views.add(view);
  const act=action=>{
   if(!current()||host.workspace.busy)return;
   const topic=host.projectTopics().find(topic=>topic.id===t.id),data=topic&&host.projectData(topic),record=data?.records.find(record=>record.id===r.id),question=data?.questions.find(question=>question.id===record?.questionId);
   if(!record||!question){host.notify('项目记录已变化，请刷新后重试');return}
   if(action==='source')host.openProjectSource(record);
   if(action==='reading'){const item=host.liveItems().find(item=>item.id===record.sourceId);if(item)ports.projectReadingEditor(topic,item);else host.notify('原资料已移除')}
   if(action==='assess')ports.projectAssessmentEditor(topic,record);
   if(action==='pin')ports.projectPinEditor(topic,question,record);
   if(action==='edit')host.projectRecordEditor(topic,question,record.kind,record);
   if(action==='delete')ports.projectDelete(topic,{type:'record.delete',id:record.id},record.kind==='claim'?'删除此结论会解除它与证据的关联，证据和原资料仍保留。':'删除此项目记录，原始资料和其他问题的记录不受影响。',record.id);
  };
  const item=r.kind==='item'?host.liveItems().find(item=>item.id===r.sourceId):null;
  const assessment=['claim','evidence'].includes(r.kind)&&r.assessment?(r.kind==='claim'?'人工置信度：':'人工证据评级：')+r.assessment.rating+(r.assessment.basis!==host.projectModel.assessmentBasis(host.workspace.data,t,r)?' · 材料已变化，待复核':''):'';
  renderRecordCard(row,{record:r,title:recordTitle(r),item,reading:host.projectData(t).reading.find(entry=>entry.itemId===item?.id)?.status||'未读',assessment,overdue:!['已完成','已取消'].includes(r.status)&&r.dueDate<localProjectDay(),compact,host,current,act});
  return view.dispose;
 }
 return {localProjectDay,recordTitle,renderProjectRecord,disposeRecords};
}
