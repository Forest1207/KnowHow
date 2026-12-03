import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function SourceLink({url,label,bindLink}) {
 const ref=useRef(null);
 useLayoutEffect(()=>{const node=ref.current;bindLink(node,url);return ()=>{node.onclick=null}},[url,bindLink]);
 return <a ref={ref} className="text-btn" href={url} target="_blank" rel="noopener noreferrer">{label}</a>;
}
function OriginalAccess({pdf,job,publisher,available,identifiable,save,onRead,onRun,bindLink}) {
 if(pdf)return <><button type="button" className="text-btn" onClick={onRead}>阅读原文</button><a className="text-btn" href={'/api/attachments/'+encodeURIComponent(pdf.id)} download={pdf.name||pdf.filename||'paper.pdf'}>下载原文</a></>;
 if(!identifiable)return publisher&&<SourceLink url={publisher} label="打开原文页面" bindLink={bindLink}/>;
 if(job?.pending)return <span className="hint" role="status">{job.label}</span>;
 return <>{job?.status==='missing'&&<span className="hint">未找到开放版本</span>}{job?.status==='failed'&&<span className="hint">{job.error||'来源访问失败'}</span>}
  {['missing','failed'].includes(job?.status)&&publisher&&<SourceLink url={publisher} label="出版商页面" bindLink={bindLink}/>}
  {available?<SourceLink url={available} label="打开开放版本" bindLink={bindLink}/>:<button type="button" className="text-btn" onClick={onRun}>{save?(job?.status==='failed'?'重试下载':'下载并保存'):job?'重新查找':'查找原文'}</button>}
 </>;
}
export function renderOriginalAccess(container,props){return mountReact(container,<OriginalAccess {...props}/>)}
export const disposeOriginalAccess=unmountReact;
