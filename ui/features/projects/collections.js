import {renderCollection,disposeCollection} from './Collections.jsx';
export function createProjectCollections(host,ports){
 const views=new Set();
 const observer=new MutationObserver(()=>{for(const view of views){if(view.root.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
 function mount(parent,topic,kind,props){
  const root=host.el('section','project-'+kind);parent.append(root);
  const owner=host.session.user?.id,epoch=host.session.epoch,page=host.projectPage,tab=host.projectTab;
  let disposed=false;
  const current=()=>!disposed&&root.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab===tab;
  const view={root,connected:root.isConnected,dispose(){if(disposed)return;disposed=true;views.delete(view);disposeCollection(root);if(!views.size)observer.disconnect()}};
  if(!views.size)observer.observe(document.body,{childList:true,subtree:true});views.add(view);
  const act=(action,id)=>{
   if(!current())return false;
   const latest=host.projectTopics().find(project=>project.id===topic.id);
   if(!latest){host.notify('项目已移除');return false}
   if(action==='filter'){if(!['all','open','overdue'].includes(id))return false;host.projectTaskFilter=id;return true}
   if(action==='note'){
    const record=host.projectData(latest).records.find(record=>record.kind==='note'&&record.sourceId===id);
    if(!record||!host.workspace.data.notes?.some(note=>note.id===id&&!note.deletedAt)){host.notify('原笔记已移除或解除关联');return false}
    host.openProjectSource(record);return true;
   }
   const item=host.projectModel.projectItemIds(host.workspace.data,latest).includes(id)&&host.liveItems().find(item=>item.id===id);
   if(!item){host.notify('原资料已移除或解除关联');return false}
   if(action==='reading'){if(host.workspace.busy)return false;ports.projectReadingEditor(latest,item)}
   if(action==='item')host.openProjectSource({kind:'item',sourceId:id});
   return true;
  };
  renderCollection(root,kind,{...props,act},current);return view.dispose;
 }
 function renderSources(parent,topic,data,stats){
  const byId=new Map(host.liveItems().map(item=>[item.id,item])),items=host.projectModel.projectItemIds(host.workspace.data,topic).map(id=>byId.get(id)).filter(Boolean);
  const notes=[...new Map(data.records.filter(record=>record.kind==='note').map(record=>[record.sourceId,record])).values()].map(record=>({record,title:ports.recordTitle(record)}));
  return mount(parent,topic,'sources',{items,notes,reading:data.reading,stats,host});
 }
 function renderTasks(parent,topic,data,today){return mount(parent,topic,'tasks',{topic,data,today,statuses:host.projectModel.TASK_STATUSES,initialFilter:host.projectTaskFilter||'all',renderRecord:ports.renderProjectRecord})}
 return {renderSources,renderTasks};
}
