import {mountReact,unmountReact} from '../../core/react-mount.jsx';

function SourceCard({source,level,status,url,current,openPdf,openSource}) {
 const page=Number.isInteger(source.page)&&source.page>0&&source.page<=100000;
 const pdf=['citation','attachment'].includes(source.kind)&&source.attachmentId&&page;
 return <>
  <div className="project-source-meta"><span className="pill">{level}</span><span className="hint">{status}</span></div>
  {url?<a className="text-btn" href={url} target="_blank" rel="noopener noreferrer" onClick={event=>{if(!current())event.preventDefault()}}>{source.title}</a>:<span>{source.title}</span>}
  {source.quote&&<blockquote>{source.quote}</blockquote>}
  {source.locator&&<p className="hint">{source.locator}</p>}
  <div className="project-source-actions">
   {pdf&&<button type="button" className="text-btn" onClick={()=>{if(current())openPdf()}}>返回原文 · 第 {source.page} 页</button>}
   {['item','note'].includes(source.kind)&&source.sourceId&&<button type="button" className="text-btn" onClick={()=>{if(current())openSource(source)}}>查看原资料</button>}
  </div>
 </>;
}

export function createProjectSourceCards(runtime,openSource) {
 const views=new Set();
 const observer=new MutationObserver(()=>{for(const view of views){if(view.root.isConnected)view.connected=true;else if(view.connected)view.dispose()}});
 function projectSourceView(parent,source) {
  const root=runtime.el('div','project-source');parent.append(root);
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
  let disposed=false;
  const view={root,connected:root.isConnected,dispose:()=>dispose()};
  const current=()=>!disposed&&root.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
  const dispose=()=>{if(disposed)return;disposed=true;views.delete(view);if(!views.size)observer.disconnect();unmountReact(root)};
  // Records are sometimes assembled off-DOM before their page is attached.
  if(!views.size)observer.observe(document.body,{childList:true,subtree:true});
  views.add(view);
  const openPdf=()=>{
   if(source.kind==='citation'){void runtime.openResearchPdf(source,{page:source.page,excerpt:source.quote});return}
   const attachment=runtime.workspace.data.items.find(item=>item.id===source.sourceId&&!item.deletedAt)?.attachments?.find(item=>item.id===source.attachmentId&&!item.deletedAt);
   if(attachment)void runtime.previewAttachment(attachment,{page:source.page,quote:source.quote});
   else runtime.notify('原附件已移除，摘录仍保留',true);
  };
  mountReact(root,<SourceCard source={source} level={runtime.projectLevelLabels[source.level]||runtime.projectLevelLabels.legacy} status={runtime.projectModel.sourceStatus(runtime.workspace.data,source)} url={runtime.safeURL(source.url)} current={current} openPdf={openPdf} openSource={openSource}/>);
  return dispose;
 }
 return {projectSourceView};
}
