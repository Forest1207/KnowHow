import {useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {renderPanel} from '../../core/react-panel';
import {SearchHighlight} from '../../components/SearchHighlight.jsx';
import {oneSearchPhrase,hiddenSearchTerms,searchHitSnippet} from '../../core/search.mjs';
function Icon({kind='file'}){return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{kind==='add'?<path d="M12 5v14M5 12h14"/>:kind==='recent'?<><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></>:kind==='library'?<path d="M4 5h4v14H4zM10 5h4v14h-4zM17 6l3 1-3 13-3-1z"/>:<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>}</svg>}
function Picker({item,recent,file,selected,busy,typeLabel,dateLabel,actions,current}){
 const [query,setQuery]=useState(''),[dragging,setDragging]=useState(false),input=useRef(null);
 const run=fn=>{if(current())fn()},term=query.trim().toLowerCase(),terms=oneSearchPhrase(term);
 const rows=recent.filter(row=>!term||String(row.attachment.name||'').toLowerCase().includes(term)||String(row.itemTitle||'').toLowerCase().includes(term));
 const shown=file||recent.find(row=>row.attachment.id===selected)?.attachment;
 const choose=value=>run(()=>actions.choose(value));
 const keyboard=(event,select,open)=>{if(event.key==='Enter'){event.preventDefault();run(open)}else if(event.key===' '){event.preventDefault();run(select)}};
 return <div className="mac-file-window">
  <div className="mac-file-titlebar"><div className="reader-lights"><button type="button" className="reader-light reader-light-close" aria-label="关闭文件选择" onClick={()=>run(actions.close)}/><span className="reader-light reader-light-min"/><span className="reader-light reader-light-max"/></div><span className="mac-file-title">最近使用</span><span className="mac-file-title-spacer"/></div>
  <div className="mac-file-toolbar"><input type="search" placeholder="搜索最近文件" aria-label="搜索最近文件" value={query} onInput={event=>{if(current())setQuery(event.currentTarget.value)}}/><button type="button" className="mac-file-add" title="从电脑选择文件" aria-label="从电脑选择文件" onClick={()=>run(()=>input.current?.click())}><Icon kind="add"/></button></div>
  <div className="mac-file-body"><aside className="mac-file-sidebar"><div className="mac-file-side-item active"><span className="mac-file-side-icon"><Icon kind="recent"/></span><span>最近使用</span></div><div className="mac-file-side-title">个人收藏</div><div className="mac-file-side-item"><span className="mac-file-side-icon"><Icon kind="library"/></span><span>我的文库</span></div><div className="mac-file-side-title">当前资料</div><strong className="mac-file-current">{item.title||'未命名条目'}</strong><p className="hint">{(item.attachments||[]).length} 个附件</p></aside>
   <section className={'mac-file-main'+(dragging?' is-over':'')} onDragOver={event=>{event.preventDefault();run(()=>setDragging(true))}} onDragLeave={()=>run(()=>setDragging(false))} onDrop={event=>{event.preventDefault();run(()=>{setDragging(false);const next=event.dataTransfer?.files?.[0];if(next)choose(next)})}}>
    <table className="mac-file-table"><thead><tr>{['名称','种类','上次打开日期'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>
     {file&&<tr key="local" className="mac-file-row selected" tabIndex={0} aria-selected="true" onClick={()=>choose(file)} onDoubleClick={()=>run(actions.open)} onKeyDown={event=>keyboard(event,()=>choose(file),actions.open)}><td><span className="mac-file-name"><span className="mac-file-icon"><Icon/></span><span>{file.name}</span></span></td><td>{typeLabel(file)}</td><td>待上传</td></tr>}
     {rows.map(row=>{const id=row.attachment.id,select=()=>actions.select(id),open=()=>actions.open(id),hit=searchHitSnippet(hiddenSearchTerms(terms,row.attachment.name),row.itemTitle);return <tr key={id} data-attachment-id={id} tabIndex={0} className={'mac-file-row'+(id===selected?' selected':'')} aria-selected={id===selected} onClick={()=>run(select)} onDoubleClick={()=>run(open)} onKeyDown={event=>keyboard(event,select,open)}><td><span className="mac-file-name"><span className="mac-file-icon"><Icon/></span><span><SearchHighlight text={row.attachment.name||'附件'} terms={terms}/></span></span>{hit&&<span className="search-hit-context"><SearchHighlight text={hit} terms={terms}/></span>}</td><td>{typeLabel(row.attachment)}</td><td>{dateLabel(row.attachment.createdAt)}</td></tr>})}
    </tbody></table><p className="mac-file-empty" hidden={Boolean(file)||rows.length>0}>没有最近文件</p>
   </section>
  </div>
  <div className="mac-file-footer"><label className="mac-file-field">文件名<input readOnly value={shown?.name||''} placeholder="未选择文件"/></label><label className="mac-file-field">文件类型<span className="mac-file-type">{shown?typeLabel(shown):'—'}</span></label><div className="mac-file-actions"><button type="button" className="outline" onClick={()=>run(actions.close)}>取消</button><button type="button" className="primary" disabled={!shown||busy} onClick={()=>run(actions.open)}>打开</button></div></div>
  <input ref={input} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.txt,.md,application/pdf,image/png,image/jpeg,text/plain,text/markdown" onChange={event=>{const next=event.currentTarget.files?.[0]||null;event.currentTarget.value='';choose(next)}}/>
 </div>;
}
export function createFilePickerView(root,current){let dispose=null;return {paint(props){flushSync(()=>{dispose=renderPanel(root,live=><Picker {...props} current={()=>live()&&current()}/>)});},dispose(){dispose?.();dispose=null}}}
