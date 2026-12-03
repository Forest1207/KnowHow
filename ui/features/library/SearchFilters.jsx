import {useId,useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
const sortChoices=[['recent','默认顺序'],['date','日期 ↓'],['title','标题 ↑'],['author','作者 ↑']];
function SearchInput({initialQuery,onSearch}){
 const composing=useRef(false);
 return <input type="search" placeholder="所有字段和标签" aria-label="搜索资料库" defaultValue={initialQuery} onCompositionStart={()=>{composing.current=true}} onCompositionEnd={event=>{composing.current=false;onSearch(event.currentTarget.value)}} onInput={event=>{if(!composing.current&&!event.nativeEvent.isComposing)onSearch(event.currentTarget.value)}}/>;
}
function FilterGroup({label,choices,selected,open,onToggle,onChange}){
 const id=useId(),list=useRef(null);
 useLayoutEffect(()=>{if(open)list.current?.querySelector('input:checked')?.focus({preventScroll:true})},[open]);
 return <div className="library-filter-group"><button type="button" className="library-filter-trigger" aria-controls={id} aria-expanded={open} onClick={onToggle}><span>{label}</span><span className="library-filter-value">{choices.find(([value])=>value===selected)?.[1]||choices[0][1]}</span></button>
  <div ref={list} className="library-filter-choices" hidden={!open} id={id} role="group" aria-label={label}>{choices.map(([value,text])=><label key={value} className="library-filter-choice"><input type="radio" name={id} value={value} checked={value===selected} onChange={event=>{if(event.currentTarget.checked)onChange(value)}}/><span>{text}</span></label>)}</div>
 </div>;
}
function Filters({tags,tag,sort,expanded,onToggle,onTag,onSort}){return <><FilterGroup label="标签" choices={tags} selected={tag} open={expanded==='tag'} onToggle={()=>onToggle('tag')} onChange={onTag}/><FilterGroup label="排序" choices={sortChoices} selected={sort} open={expanded==='sort'} onToggle={()=>onToggle('sort')} onChange={onSort}/></>}
export function createLibrarySearchFilters(host){
 const owner=host.session.user?.id,epoch=host.session.epoch;
 const search=host.el('span','library-toolbar-search'),filters=host.el('details','library-filter-menu'),summary=host.el('summary'),options=host.el('div','library-filter-options');
 summary.setAttribute('aria-label','筛选与排序');summary.append(host.libraryGlyph('filter'));filters.append(summary,options);
 let disposed=false,timer=null,expanded=null;
 const current=()=>!disposed&&search.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='library';
 const tags=()=>[['','所有标签'],...[...new Set([...host.liveItems().flatMap(item=>item.tags||[]),host.route.tag].filter(Boolean))].sort().map(value=>[value,value])];
 function paint(){if(disposed)return;mountReact(options,<Filters tags={tags()} tag={host.route.tag||''} sort={host.sort} expanded={expanded}
  onToggle={name=>{if(current()&&filters.open){expanded=expanded===name?null:name;paint()}}}
  onTag={value=>{if(!current()||!filters.open)return;if(!tags().some(([tag])=>tag===value)){paint();return}host.route.tag=value;host.renderLibraryResults();host.renderLibraryTags();paint()}}
  onSort={value=>{if(!current()||!filters.open||!sortChoices.some(([sort])=>sort===value))return;host.sort=value;host.renderLibraryResults();paint()}}/>)}
 const toggle=()=>{if(current()){expanded=null;paint()}};filters.addEventListener('toggle',toggle);
 mountReact(search,<SearchInput initialQuery={host.route.query||''} onSearch={value=>{if(!current())return;host.route.query=value;clearTimeout(timer);timer=setTimeout(()=>{timer=null;if(current())host.renderLibraryResults()},150)}}/>);
 const observer=new MutationObserver(()=>{if(!search.isConnected)dispose()});const content=document.getElementById('content');if(content)observer.observe(content,{childList:true,subtree:true});
 function dispose(){if(disposed)return;disposed=true;clearTimeout(timer);observer.disconnect();filters.removeEventListener('toggle',toggle);unmountReact(search);unmountReact(options)}
 paint();return {search,filters,dispose};
}
