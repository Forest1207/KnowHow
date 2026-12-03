import {ProjectDirectory,ProjectHeader,ProjectOverview,renderHome,disposeHome} from './Home.jsx';
export function createProjectHome(host,ports){
 const views=new Set();
 const observer=new MutationObserver(()=>{for(const view of views){if(view.root.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
 function mount(parent,Component,props,topic){
  const root=host.el('div','project-home-section');parent.append(root);
  const owner=host.session.user?.id,epoch=host.session.epoch,page=host.projectPage,tab=host.projectTab;
  let disposed=false;
  const sessionCurrent=()=>!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch;
  const current=()=>!disposed&&root.isConnected&&sessionCurrent()&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab===tab;
  const view={root,connected:root.isConnected,dispose(){if(disposed)return;disposed=true;views.delete(view);disposeHome(root);if(!views.size)observer.disconnect()}};
  if(!views.size)observer.observe(document.body,{childList:true,subtree:true});views.add(view);
  const act=(action,id)=>{
   if(!current())return;
   if(action==='create'){if(!host.workspace.busy)ports.createProject();return}
   if(action==='all'){host.openProject('');return}
   const latest=host.projectTopics().find(project=>project.id===(action==='open'?id:topic?.id));
   if(!latest){host.notify('项目已移除');return}
   if(action==='open'){host.openProject(latest.id);return}
   if(action==='ask'){ports.askProject(latest);return}
   if(action==='board'){if(host.whiteboardTarget){host.route.view='map';host.canvasOpen('')}return}
   if(action==='tab'){host.projectTab=id;host.render();return}
   if(action==='question'){
    if(!host.projectData(latest).questions.some(question=>question.id===id)){host.notify('研究问题已移除');return}
    host.projectTab='questions';
    const samePage=()=>sessionCurrent()&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab==='questions';
    let locating=true;
    const stop=()=>{locating=false;pending.disconnect();clearTimeout(timer)};
    const locate=()=>{if(!locating)return;if(!samePage()){stop();return}const target=document.getElementById('project-question-'+id);if(target&&parent.contains(target)){stop();target.scrollIntoView()}};
    const pending=new MutationObserver(locate),timer=setTimeout(stop,3000);
    pending.observe(parent,{childList:true,subtree:true});
    Promise.resolve(host.render()).then(locate,stop);
   }
  };
  renderHome(root,Component,{...props,act},current);
  return view.dispose;
 }
 function renderDirectory(parent,today){const projects=host.projectTopics().map(topic=>({topic,data:host.projectData(topic),stats:host.projectModel.projectStats(host.workspace.data,topic,today)}));return mount(parent,ProjectDirectory,{projects},null)}
 function renderHeader(parent,topic){return mount(parent,ProjectHeader,{topic,tab:host.projectTab,whiteboard:!!host.whiteboardTarget},topic)}
 function renderOverview(parent,topic,data,stats){return mount(parent,ProjectOverview,{topic,data,stats,renderRecord:ports.renderProjectRecord},topic)}
 return {renderDirectory,renderHeader,renderOverview};
}
