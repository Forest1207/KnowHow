import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
import {searchHitRanges} from '../../core/search.mjs';
function Highlight({text='',terms,className}) {
  const value=String(text),parts=[];let end=0;
  for(const[start,next]of searchHitRanges(value,terms)){parts.push(value.slice(end,start),<mark key={start} className="search-hit">{value.slice(start,next)}</mark>);end=next}
  return <span className={className}>{parts}{value.slice(end)}</span>;
}
function ReferenceRow({row,terms,actions}) {
  const ref=useRef(null);
  useLayoutEffect(()=>{actions.bindRow(row.reference,ref.current)},[actions,row.reference]);
  return <div ref={ref} className={'library-reference-item'+(row.owned?' owned':'')+(row.active?' active':'')} tabIndex={0} role="button" aria-haspopup="dialog" aria-expanded={row.active}
    onClick={()=>actions.open(row.reference,ref.current)} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();actions.open(row.reference,ref.current)}}}>
    <span className="library-reference-dot" title={row.owned?'已在文库中':''}/><div className="library-reference-text">
      <Highlight className="library-reference-title" text={row.reference.title||row.reference.doi||'未命名文献'} terms={terms}/>
      {row.meta&&<Highlight className="library-reference-meta" text={row.meta} terms={terms}/>}
      {row.snippet&&<Highlight className="library-reference-meta search-hit-context" text={row.snippet} terms={row.remaining}/>}
    </div><button type="button" className="library-reference-add" aria-label={row.owned?'在文库中查看':'加入文库'} title={row.owned?'在文库中查看':'加入文库'} onClick={event=>{event.stopPropagation();actions.add(row.reference)}}>+</button>
  </div>;
}
function References({rows,terms,status,phase,canExport,actions}) {
  const list=useRef(null);
  return <><div className="library-references-toolbar"><input type="search" placeholder="搜索参考文献" aria-label="搜索参考文献" onInput={event=>actions.query(event.currentTarget.value)} onKeyDown={event=>{
    if(event.nativeEvent.isComposing||event.keyCode===229)return;
    if(event.key==='Escape'&&event.currentTarget.value){event.preventDefault();event.stopPropagation();event.currentTarget.value='';actions.query('')}
    else if(event.key==='ArrowDown'){const first=list.current.querySelector('.library-reference-item');if(first){event.preventDefault();first.focus()}}
  }}/><button type="button" className="text-btn" disabled={!canExport} data-ui-disabled={String(!canExport)} onClick={actions.export}>导出 RIS</button></div>
    <p className="hint library-references-status" role="status">{status}</p>
    <div className="library-references-actions">{(phase==='idle'||phase==='error')&&<button type="button" className="outline" onClick={actions.load}>{phase==='error'?'重试':'抓取参考文献'}</button>}</div>
    <div ref={list} className="library-reference-list">{rows.map(row=><ReferenceRow key={row.key} {...{row,terms,actions}}/>)}{phase==='ready'&&!rows.length&&<p className="hint">没有匹配的参考文献</p>}</div>
  </>;
}
export function renderReferences(container,props){return mountReact(container,<References {...props}/>)}
export const disposeReferences=unmountReact;
