import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
import {searchHitRanges} from '../../core/search.mjs';
function Highlight({text,terms}){const parts=[];let end=0;for(const [start,next] of searchHitRanges(text,terms)){parts.push(text.slice(end,start),<mark className="search-hit" key={start}>{text.slice(start,next)}</mark>);end=next}return <>{parts}{text.slice(end)}</>}
function Search({query,act}){const composing=useRef(false);return <input type="search" className="note-search" placeholder="搜索笔记" aria-label="搜索笔记" defaultValue={query} onCompositionStart={()=>{composing.current=true}} onCompositionEnd={event=>{composing.current=false;act('query',event.currentTarget.value)}} onInput={event=>{if(!composing.current&&!event.nativeEvent.isComposing)act('query',event.currentTarget.value)}}/>}
function Sidebar({tab,query,entries,headings,draft,active,collapsed,terms,addIcon,current,act,focused,restore,scroll}){
 const tabs=useRef({}),items=useRef(null);
 useLayoutEffect(()=>{if(items.current&&scroll!==undefined)items.current.scrollTop=scroll;if(restore&&document.activeElement===document.body){if(focused.isConnected)focused.focus({preventScroll:true});else items.current?.parentElement?.querySelector('.note-search')?.focus({preventScroll:true})}});
 const outline=[],min=headings.length?Math.min(...headings.map(heading=>heading.level)):0;let hideBelow=Infinity;
 for(let index=0;index<headings.length;index++){const heading=headings[index];if(heading.level>hideBelow)continue;hideBelow=Infinity;const key=(draft?.id||'')+':'+heading.index+':'+heading.level+':'+heading.text,parent=headings[index+1]?.level>heading.level,isCollapsed=parent&&collapsed.has(key);outline.push({heading,key,parent,isCollapsed});if(isCollapsed)hideBelow=heading.level}
 return <>
  <div className="note-side-tabs" role="tablist" aria-label="笔记侧栏">{[['files','文件'],['outline','大纲']].map(([id,label])=><button type="button" key={id} ref={node=>{tabs.current[id]=node}} id={'note-tab-'+id} role="tab" aria-controls={id==='files'?'noteFiles':'noteOutline'} aria-selected={tab===id} tabIndex={tab===id?0:-1} className={'note-side-tab'+(tab===id?' active':'')} onClick={()=>act('tab',id)} onKeyDown={event=>{if(!current())return;if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?'files':event.key==='End'?'outline':id==='files'?'outline':'files';act('tab',next);tabs.current[next]?.focus()}}}>{label}</button>)}</div>
  {tab==='files'?<div className="note-files-panel" id="noteFiles" role="tabpanel" aria-labelledby="note-tab-files">
   <Search query={query} act={act}/>
   <div id="noteItems" className="note-items" ref={items} onContextMenu={event=>{event.preventDefault();act('menu',null,event)}}>
    {entries.map(entry=><button type="button" key={entry.id} data-note-id={entry.id} className={'note-item'+(entry.id===draft?.id?' active':'')} aria-current={entry.id===draft?.id?'page':undefined} title={entry.title} onClick={()=>act('open',entry.id)} onContextMenu={event=>{event.preventDefault();event.stopPropagation();act('menu',entry.id,event)}}><span className="note-item-title"><Highlight text={entry.title} terms={terms}/></span><span className="note-item-date">{entry.date}</span>{entry.snippet&&<span className="note-item-snippet"><Highlight text={entry.snippet} terms={terms}/></span>}</button>)}
    {!entries.length&&<p className="hint">{query.trim()?'没有匹配的笔记':'还没有笔记'}</p>}
   </div>
   <button type="button" className="note-new" id="newNote" onClick={()=>act('new')}><span className="row-icon" aria-hidden="true" dangerouslySetInnerHTML={{__html:addIcon}}/><span>新建笔记</span></button>
  </div>:<div id="noteOutline" className="note-outline" role="tabpanel" aria-labelledby="note-tab-outline"><nav aria-label="大纲">{outline.map(({heading,key,parent,isCollapsed})=><div className={'note-outline-row'+(heading.index===active?' active':'')} key={heading.index} style={{paddingLeft:(heading.level-min)*16}}>
   {parent?<button type="button" className={'note-outline-toggle'+(isCollapsed?' collapsed':'')} aria-label={(isCollapsed?'展开 ':'折叠 ')+heading.text} aria-expanded={!isCollapsed} data-note-outline-control={'toggle:'+heading.index} onClick={()=>act('collapse',key)}/>:<span className="note-outline-spacer"/>}
   <button type="button" className={'note-outline-item note-outline-h'+heading.level} title={heading.text} data-note-outline-control={'item:'+heading.index} aria-current={heading.index===active?'location':undefined} onClick={()=>act('heading',heading)}>{heading.text}</button>
  </div>)}</nav></div>}
 </>;
}
export function createNoteSidebarController(runtime){
 const views=new Map();
 function dispose(box){const view=views.get(box);if(!view)return;views.delete(box);view.observer.disconnect();unmountReact(box);box.replaceChildren()}
 function render(box,props){
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch;let view=views.get(box);
  if(view&&(view.owner!==owner||view.epoch!==epoch)){dispose(box);view=null}
  if(!view){view={owner,epoch,props};view.observer=new MutationObserver(()=>{if(!box.isConnected)dispose(box)});view.observer.observe(document.body,{childList:true,subtree:true});views.set(box,view)}view.props=props;
  const current=()=>views.get(box)===view&&box.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&runtime.route.view==='notes'&&runtime.noteDraft===view.props.draft;
  const act=(action,value,event)=>{if(!current())return;view.props.act(action,value,event)};
  const needle=props.query.trim().toLocaleLowerCase(),terms=runtime.oneSearchPhrase(props.query);
  const entries=props.entries.filter(note=>!needle||note.body.toLocaleLowerCase().includes(needle)).map(note=>{const title=runtime.noteTitle(note.body),snippet=String(note.body).split('\n').filter(line=>line.trim()&&!runtime.noteFence.test(line)&&!/^\s*\|?\s*:?-{3,}/.test(line)).slice(1).map(runtime.notePlain).join(' ').replace(/\s*\|\s*/g,' ').trim().slice(0,90),hit=runtime.searchHitSnippet(runtime.hiddenSearchTerms(terms,title),title,note.body);return {id:note.id,title,date:note.updatedAt?new Date(note.updatedAt).toLocaleDateString('zh-CN'):'未保存',snippet:hit||snippet}});
  const list=box.querySelector('#noteItems'),focused=box.ownerDocument.activeElement;
  mountReact(box,<Sidebar {...props} focused={focused} restore={list?.contains(focused)} scroll={list?.scrollTop} entries={entries} terms={terms} addIcon={runtime.icons.add} current={current} act={act}/>);
 }
 return {render,dispose};
}
