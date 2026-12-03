import {flushSync} from 'react-dom';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
const messages={
 loading:['正在准备白板','即将打开你的研究空间'],
 slow:['加载时间较长','请检查网络连接，或重新加载'],
 error:['暂时无法打开白板','请检查网络连接后重试'],
};
function Boot({status,onRetry}){
 const [title,detail]=messages[status];
 return <><div className="wb-boot-mark" aria-hidden="true">◇</div><h2>{title}</h2><p>{detail}</p><button type="button" className="outline wb-boot-retry" hidden={status==='loading'} onClick={onRetry}>重新加载</button></>;
}
export function createWhiteboardBoot(container,onRetry){
 const node=document.createElement('section');node.className='wb-boot';node.setAttribute('role','status');node.setAttribute('aria-live','polite');let disposed=false;
 function show(status){if(disposed)return;if(node.parentNode!==container)container.replaceChildren(node);flushSync(()=>mountReact(node,<Boot status={status} onRetry={()=>{if(!disposed&&node.isConnected)onRetry()}}/>))}
 function dispose(){if(disposed)return;disposed=true;unmountReact(node);node.remove()}
 return {show,dispose};
}
