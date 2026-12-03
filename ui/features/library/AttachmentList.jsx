import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Attachment({file,actions}) {
  const ref=useRef(null),name=file.name||file.filename||'附件',linked=file.kind==='link';
  const href=linked?(actions.safeURL(file.url)?file.url:null):'/api/attachments/'+encodeURIComponent(file.id);
  useLayoutEffect(()=>{
    const node=ref.current;if(!node)return;
    actions.bindLink(node,file);return ()=>{node.onclick=null};
  },[actions,file]);
  return <div className="attachment">
    {href?<a ref={ref} href={href} target={linked?'_blank':undefined} rel={linked?'noopener noreferrer':undefined} download={linked?undefined:file.name||file.filename||''}>{name}</a>:<span>{name}</span>}
    {!linked&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(name)&&<button type="button" className="text-btn" onClick={()=>actions.preview(file.id)}>预览</button>}
    {!linked&&/\.pdf$/i.test(name)&&<button type="button" className="text-btn" onClick={()=>actions.identify(file.id)}>检索文献信息</button>}
  </div>;
}
function AttachmentList({files,saved,actions}) {
  return <>{files.map(file=><Attachment key={file.id} {...{file,actions}}/>)}
    <button type="button" className="outline" onClick={actions.add}>添加附件</button>
    <input id={saved?'libraryFileUpload':'libraryDraftUpload'} type="file" hidden disabled={!saved} data-ui-disabled={saved?undefined:'true'} aria-label="上传附件" onChange={event=>actions.upload(event.currentTarget.files?.[0])}/>
  </>;
}
export function renderAttachmentList(container,props){return mountReact(container,<AttachmentList {...props}/>)}
export const disposeAttachmentList=unmountReact;
