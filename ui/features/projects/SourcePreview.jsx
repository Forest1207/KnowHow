import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function SourcePreview({source}) {
 return <>{source&&<p className="hint">{source.label}</p>}<pre className="project-source-preview" aria-label="可核对的来源文字">{source?.text||'没有可用摘录；仅能记录元数据。'}</pre></>;
}
export function createProjectSourcePreview(runtime){
 let activeDispose=null;
 return parent=>{
  activeDispose?.();
  const root=runtime.el('div','wide project-source-selection');parent.append(root);
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch,dialog=root.closest('dialog');let disposed=false;
  const current=()=>!disposed&&root.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
  const dispose=()=>{if(disposed)return;disposed=true;observer.disconnect();dialog?.removeEventListener('close',close);unmountReact(root);if(activeDispose===dispose)activeDispose=null};
  const close=()=>{if(!dialog.open)dispose()};
  const observer=new MutationObserver(()=>{if(!root.isConnected)dispose()});observer.observe(parent,{childList:true});dialog?.addEventListener('close',close);activeDispose=dispose;
  const update=source=>{if(!current())return false;mountReact(root,<SourcePreview source={source}/>);return true};
  update(null);return {update,dispose};
 };
}
