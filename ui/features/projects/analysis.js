import {renderAnalysis,disposeAnalysis} from './Analysis.jsx';
export function createProjectAnalysis(host,ports){
function askProject(t,q,prompt=q?.text||''){if(host.researchNavigationBlocked())return false;host.researchFromTopic(t);host.draftProjectChat={id:t.id,questionId:q?.id||''};host.researchQuestion=prompt;host.researchRefresh();return true}
function projectAnalysisPrompt(t,q){
 return askProject(t,q,'请分析当前研究'+(q?'问题':'项目')+'的证据。逐项列出结论及记录 ID、支持与反对证据、实际来源摘录与范围；比较研究对象、方法、样本、偏倚及适用条件，区分真正结果冲突与研究条件差异。识别重复来源及缺失证据。给出证据立场、质量和结论置信度的建议及理由，但不要把数量当作可靠性或概率。没有材料就明确无法判断。最后给出需人工确认的修改建议和下一步任务，不把建议描述成已保存的结果。');
}
const views=new Map();
const observer=new MutationObserver(()=>{for(const view of views.values()){if(view.root.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
function renderProjectAnalysis(parent,t){
 const owner=host.session.user?.id,epoch=host.session.epoch,page=host.projectPage,tab=host.projectTab;
 let view=views.get(parent);
 if(view&&(view.id!==t.id||view.owner!==owner||view.epoch!==epoch||view.page!==page||view.tab!==tab||view.root.parentNode!==parent)){view.dispose();view=null}
 if(!view){
  const root=host.el('section','project-analysis');root.setAttribute('aria-label','项目证据分析');parent.append(root);
  view={root,id:t.id,owner,epoch,page,tab,connected:root.isConnected};
  view.current=()=>views.get(parent)===view&&root.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab===tab;
  view.dispose=()=>{if(views.get(parent)!==view)return;views.delete(parent);disposeAnalysis(root);root.remove();if(!views.size)observer.disconnect()};
  view.act=(action,questionId,claimId)=>{
   if(!view.current()||host.workspace.busy)return;
   const topic=host.projectTopics().find(topic=>topic.id===t.id);
   if(!topic){host.notify('项目已移除');return}
   if(action==='project'){projectAnalysisPrompt(topic);return}
   const data=host.projectData(topic),question=data.questions.find(question=>question.id===questionId);
   if(!question){host.notify('研究问题已移除');return}
   if(action==='question'){projectAnalysisPrompt(topic,question);return}
   const claim=data.records.find(record=>record.id===claimId&&record.questionId===questionId&&record.kind==='claim');
   if(!claim){host.notify('结论已变化，请刷新后重试');return}
   ports.projectAssessmentEditor(topic,claim);
  };
  if(!views.size)observer.observe(document.body,{childList:true,subtree:true});views.set(parent,view);
 }
 const data=host.projectData(t),questions=data.questions.map(question=>({question,claims:data.records.filter(record=>record.questionId===question.id&&record.kind==='claim').map(claim=>({claim,analysis:host.projectModel.evidenceAnalysis(host.workspace.data,t,claim)}))}));
 renderAnalysis(view.root,{topic:t,questions,stances:host.projectModel.STANCES,renderRecord:ports.renderProjectRecord,current:view.current,act:view.act});
 return view.dispose;
}
return {askProject,projectAnalysisPrompt,renderProjectAnalysis};
}
