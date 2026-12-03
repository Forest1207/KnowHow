import {renderOutputs,disposeOutputs} from './Outputs.jsx';
const reviewPrompt='基于当前项目的研究问题、结论和可核对来源，拟定综述提纲与论证顺序。分开呈现支持与反对证据，保留来源标题和链接，标明摘要、全文摘录与用户判断的区别。明确研究空白和待补充章节。不要编造文献、方法细节或将提纲当成已完成综述。';
export function createProjectOutputs(host,ports){
 const views=new Map();
 const observer=new MutationObserver(()=>{for(const view of views.values()){if(view.root.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
 function renderProjectOutputs(parent,t){
  const owner=host.session.user?.id,epoch=host.session.epoch,page=host.projectPage,tab=host.projectTab;
  let view=views.get(parent);
  if(view&&(view.id!==t.id||view.owner!==owner||view.epoch!==epoch||view.page!==page||view.tab!==tab||view.root.parentNode!==parent)){view.dispose();view=null}
  if(!view){
   const root=host.el('section','project-outputs');root.setAttribute('aria-label','研究成果版本');parent.append(root);
   view={root,id:t.id,owner,epoch,page,tab,connected:root.isConnected};
   const current=()=>views.get(parent)===view&&root.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab===tab;
   view.dispose=()=>{if(views.get(parent)!==view)return;views.delete(parent);disposeOutputs(root);root.remove();if(!views.size)observer.disconnect()};
   view.act=(action,id)=>{
    if(!current()||host.workspace.busy)return;
    const topic=host.projectTopics().find(topic=>topic.id===t.id);
    if(!topic){host.notify('项目已移除');return}
    if(action==='report'||action==='outline'){host.projectOutputEditor(topic,action);return}
    if(action==='ai'){if(host.researchNavigationBlocked())return;ports.askProject(topic);host.researchQuestion=reviewPrompt;host.researchRefresh();return}
    const output=host.projectData(topic).outputs.find(output=>output.id===id);
    if(!output){host.notify('成果版本已移除');return}
    const name=output.title.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g,'_').slice(0,120).trim()||'研究成果';
    if(action==='basis'){host.projectTab='questions';host.render()}
    if(action==='markdown')host.canvasDownload(name+'.md',output.content,'text/markdown');
    if(action==='json')host.canvasDownload(name+'.json',JSON.stringify({...output,projectId:topic.id},null,2),'application/json');
    if(action==='copy')host.projectOutputEditor(topic,output.kind,output);
    if(action==='delete')ports.projectDelete(topic,{type:'output.delete',id:output.id,confirmed:true},'仅删除此成果版本，不影响项目记录。',output.id);
   };
   if(!views.size)observer.observe(document.body,{childList:true,subtree:true});views.set(parent,view);
  }
  renderOutputs(view.root,{outputs:host.projectData(t).outputs,basis:host.projectModel.projectBasis(host.workspace.data,t),act:view.act});
  return view.dispose;
 }
 return {renderProjectOutputs};
}
