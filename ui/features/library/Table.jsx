import {Fragment, useLayoutEffect, useRef} from 'react';
import {mountReact} from '../../core/react-mount.jsx';
import {searchHitRanges} from '../../core/search.mjs';

function Highlight({text='',terms,className,...props}) {
  const value=String(text),parts=[];let end=0;
  for(const [start,next] of searchHitRanges(value,terms)) {parts.push(value.slice(end,start),<mark className="search-hit" key={start}>{value.slice(start,next)}</mark>);end=next}
  return <span className={className} {...props}>{parts}{value.slice(end)}</span>;
}
function Glyph({name,icons}) {return <span className={'library-glyph library-glyph-'+name} aria-hidden="true" dangerouslySetInnerHTML={{__html:icons[name]}}/>}
function ItemRow({data,index,items,itemIds,selected,terms,icons,actions}) {
  const {item,displayType,snippet,remaining}=data,ref=useRef(null),saved=itemIds.has(item.id);
  useLayoutEffect(()=>{
    const node=ref.current;if(!saved)return;
    actions.bindDrop(node,{kind:'item',id:item.id});
    return ()=>{node.ondrop=node.ondragover=node.ondragleave=null;node.classList.remove('drop-target')};
  },[actions,saved,item.id]);
  const attachments=item.attachments||[];
  return <tr ref={ref} className={'item'+(selected===item.id?' active':'')} id={'libraryRow-'+index} data-item-id={item.id} tabIndex={0}
    aria-selected={selected===item.id} aria-haspopup="menu" aria-keyshortcuts="Shift+F10" draggable={saved}
    onClick={()=>actions.select(item.id)} onContextMenu={event=>actions.context(event,item.id)}
    onDragStart={saved?event=>actions.drag(event,{kind:'item',id:item.id,label:item.title}):undefined} onDragEnd={saved?actions.endDrag:undefined}
    onKeyDown={event=>{
      if(event.target!==event.currentTarget)return;
      if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')actions.context(event,item.id);
      else if(event.key==='Enter'||event.key===' '){event.preventDefault();actions.select(item.id,index)}
      else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const next=Math.max(0,Math.min(items.length-1,index+(event.key==='ArrowDown'?1:-1)));actions.select(items[next].item.id,next)}
      else if(event.key==='Delete'&&!item.deletedAt&&saved){event.preventDefault();actions.trash(item.id)}
    }}>
    <td className="library-item-title" title={item.title||'未命名条目'}>
      <Glyph name="file" icons={icons}/><Highlight className="library-title-text" data-library-title={item.id} text={item.title||'未命名条目'} terms={terms}/><span className="sr-only">{displayType}</span>
      {snippet&&<Highlight className="library-search-hit-snippet search-hit-context" text={snippet} terms={remaining}/>}
    </td>
    <td className="library-item-author" title={item.authors||''}><Highlight text={item.authors||''} terms={terms}/></td>
    <td className="library-item-files">{attachments.length?<button type="button" className="attachment-count" aria-label={`${item.title}：${attachments.length} 个附件`} onClick={event=>{event.stopPropagation();actions.attachments(item.id,attachments[0].id)}}>{attachments.length}</button>:<span className="hint">—</span>}</td>
  </tr>;
}
function FileRow({item,file,index,fileIndex,selectedAttachment,terms,icons,actions}) {
  return <tr className={'library-file-row'+(selectedAttachment===file.id?' active':'')} id={'libraryFile-'+index+'-'+fileIndex} tabIndex={-1} draggable
    onContextMenu={event=>actions.context(event,item.id,file.id)} onDragStart={event=>actions.drag(event,{kind:'attachment',id:file.id,itemId:item.id,label:file.name})} onDragEnd={actions.endDrag}>
    <td colSpan={3}><button type="button" className="text-btn" aria-haspopup="menu" aria-keyshortcuts="Shift+F10" onClick={()=>actions.file(item.id,file.id)} onKeyDown={event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')actions.context(event,item.id,file.id)}}><Glyph name="file" icons={icons}/><Highlight text={file.name||file.filename||'附件'} terms={terms}/></button></td>
  </tr>;
}
function Table({items,itemIds,terms,selected,selectedAttachment,sort,icons,actions,emptyText,canClear,focus}) {
  const ref=useRef(null);
  useLayoutEffect(()=>{if(focus) [...ref.current.querySelectorAll('tr.item')].find(row=>row.dataset.itemId===focus.id)?.focus()},[focus]);
  return <><div className="listhead"><span>{items.length} 条记录</span></div>
    <table ref={ref} className="library-table" aria-label="资料列表"><thead><tr>
      {[['标题','title'],['创建者','author']].map(([name,key])=><th key={key} scope="col" aria-sort={sort===key?'ascending':'none'}><button type="button" className="table-sort" onClick={()=>actions.sort(key)}>{name}</button></th>)}
      <th scope="col" title="附件"><Glyph name="attachment" icons={icons}/><span className="sr-only">附件</span></th>
    </tr></thead><tbody>{items.map((data,index)=><Fragment key={data.item.id}>
      <ItemRow {...{data,index,items,itemIds,selected,terms,icons,actions}}/>
      {selected===data.item.id&&(data.item.attachments||[]).map((file,fileIndex)=><FileRow key={file.id} item={data.item} {...{file,index,fileIndex,selectedAttachment,terms,icons,actions}}/>)}
    </Fragment>)}</tbody></table>
    {!items.length&&<div className="library-empty"><p>{emptyText}</p>{canClear&&<button type="button" className="outline" onClick={actions.clear}>清除搜索与筛选</button>}</div>}
  </>;
}
export function renderLibraryTable(container,props){return mountReact(container,<Table {...props}/>)}
