import {renderQuestions,disposeQuestions} from './Questions.jsx';
export function createProjectQuestions(host,ports){
 const views=new Set();
 const observer=new MutationObserver(()=>{for(const view of views){if(view.root.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
 function renderProjectQuestions(parent,topic,data){
  const root=host.el('section','project-questions');parent.append(root);
  const owner=host.session.user?.id,epoch=host.session.epoch,page=host.projectPage,tab=host.projectTab;
  let disposed=false;
  const current=()=>!disposed&&root.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab===tab;
  const view={root,connected:root.isConnected,dispose(){if(disposed)return;disposed=true;views.delete(view);disposeQuestions(root);if(!views.size)observer.disconnect()}};
  if(!views.size)observer.observe(document.body,{childList:true,subtree:true});views.add(view);
  const act=(action,id,kind)=>{
   if(!current()||host.workspace.busy&&!['ask','pin'].includes(action))return;
   const latest=host.projectTopics().find(project=>project.id===topic.id);
   if(!latest){host.notify('项目已移除');return}
   if(action==='create'){ports.projectQuestionEditor(latest,kind);return}
   const latestData=host.projectData(latest),question=latestData.questions.find(question=>question.id===id);
   if(!question){host.notify('研究问题已移除');return}
   if(action==='edit')ports.projectQuestionEditor(latest,question.kind,question);
   if(action==='link')ports.linkProjectSource(latest,question);
   if(action==='ask')ports.askProject(latest,question);
   if(action==='pin')ports.projectPinEditor(latest,question);
   if(action==='record')host.projectRecordEditor(latest,question,kind);
   if(action==='delete'){const count=latestData.records.filter(record=>record.questionId===id).length;ports.projectDelete(latest,{type:'question.delete',id,confirmed:true},`将删除此问题及其 ${count} 条项目记录。原文献、笔记和其他问题不受影响。`,id)}
  };
  renderQuestions(root,{topic,data,stances:host.projectModel.STANCES,kinds:host.projectKinds,renderRecord:ports.renderProjectRecord,current,act});
  return view.dispose;
 }
 return {renderProjectQuestions};
}
