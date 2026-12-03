import {renderCanvasLinks,disposeCanvasLinks} from './CanvasLinks.jsx';
export function createProjectCanvas(host){
 const views=new Map();
 const observer=new MutationObserver(()=>{for(const view of views.values()){if(view.root.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
 function projectPinEditor(t,q,r){
  host.whiteboardTarget=null;host.whiteboardPendingSource={kind:'project',projectId:t.id,...(r?{recordId:r.id}:{questionId:q.id})};host.route.view='map';host.canvasOpen('');
 }
 function renderProjectCanvas(parent,topic){
  const owner=host.session.user?.id,epoch=host.session.epoch,page=host.projectPage,tab=host.projectTab;
  let view=views.get(parent);
  if(view&&(view.id!==topic.id||view.owner!==owner||view.epoch!==epoch||view.page!==page||view.tab!==tab||view.root.parentNode!==parent)){view.dispose();view=null}
  if(!view){
   const root=host.el('section','project-canvas-links');parent.append(root);
   view={root,id:topic.id,owner,epoch,page,tab,connected:root.isConnected,questions:[],boards:[],loading:false,error:'',flight:null};
   const current=()=>views.get(parent)===view&&root.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='topics'&&host.projectPage===page&&host.projectTab===tab;
   view.dispose=()=>{if(views.get(parent)!==view)return;views.delete(parent);disposeCanvasLinks(root);root.remove();if(!views.size)observer.disconnect()};
   const project=()=>{if(!current())return null;const latest=host.projectTopics().find(project=>project.id===topic.id);if(!latest)host.notify('项目已移除');return latest};
   const pin=id=>{const latest=project();if(!latest)return;const question=host.projectData(latest).questions.find(question=>question.id===id);if(question)projectPinEditor(latest,question);else host.notify('研究问题已移除')};
   const open=id=>{if(!project()||!view.boards.some(board=>board.boardId===id))return;host.whiteboardTarget=id;host.route.view='map';host.canvasOpen('')};
   const paint=()=>renderCanvasLinks(root,{questions:view.questions,boards:view.boards,loading:view.loading,error:view.error,current,pin,open,retry:()=>void view.load()});
   view.load=()=>{
    if(view.flight)return view.flight;
    if(!current())return Promise.resolve();
    view.loading=true;view.error='';paint();
    view.flight=Promise.resolve().then(()=>host.api('/api/canvases/research-links?projectId='+encodeURIComponent(topic.id))).then(result=>{
     if(!current())return;
     if(!Array.isArray(result?.links)||result.links.some(link=>!link||typeof link.boardId!=='string'||!link.boardId||typeof link.title!=='string'))throw Error('关联白板数据无效，请重试');
     const grouped=new Map();for(const link of result.links){if(!grouped.has(link.boardId))grouped.set(link.boardId,{boardId:link.boardId,title:link.title,count:0});grouped.get(link.boardId).count++}view.boards=[...grouped.values()];
    }).catch(error=>{if(current())view.error=error.message||'关联白板读取失败'}).finally(()=>{view.flight=null;if(current()){view.loading=false;paint()}});
    return view.flight;
   };
   if(!views.size)observer.observe(document.body,{childList:true,subtree:true});views.set(parent,view);
  }
  view.questions=host.projectData(topic).questions;
  return view.load();
 }
 return {projectPinEditor,renderProjectCanvas};
}
