import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function ReferenceCard({reference,detail,owned,adding,actions}) {
  const link=useRef(null),data=detail&&!detail.error?detail:{},url=data.url||reference.url,title=data.title||reference.title||reference.doi||'未命名文献';
  const authors=String(data.authors||reference.authors||'').split(/\s*;\s*|,\s+(?=[A-Z][a-z])/).map(value=>value.trim().replace(/\.$/,'')).filter(Boolean);
  const venue=[data.journal||reference.journal,data.year||reference.year].filter(Boolean).join(' · '),cited=data.citedBy??reference.citedBy;
  useLayoutEffect(()=>{const node=link.current;if(node){actions.bindLink(node,url);return ()=>{node.onclick=null}}},[actions,url]);
  useLayoutEffect(()=>{actions.position()});
  return <>{actions.safeURL(url)?<a ref={link} className="reference-card-title" href={url} target="_blank" rel="noopener noreferrer">{title}</a>:<span className="reference-card-title">{title}</span>}
    {authors.length>0&&<p className="reference-card-authors">{authors.join(' / ')}</p>}{venue&&<p className="reference-card-venue">{venue}</p>}
    <p className="reference-card-abstract" role="status">{detail?.error||(!detail?'读取摘要…':data.abstract||'暂无摘要')}</p>
    {detail?.error&&<button type="button" className="text-btn" onClick={actions.retry}>重试</button>}
    <div className="reference-card-foot"><span className="reference-card-cited">{Number.isFinite(cited)?'被引用 '+cited.toLocaleString('en-US')+' 次':'被引用 —'}</span>
      <button type="button" className="text-btn" disabled={adding} onClick={actions.add}>{adding?'正在加入…':owned?'在文库中查看':'加入文库'}</button>
    </div>
  </>;
}
export function renderReferenceCard(container,props){return mountReact(container,<ReferenceCard {...props}/>)}
export const disposeReferenceCard=unmountReact;
