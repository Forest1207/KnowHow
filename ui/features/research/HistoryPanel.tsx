import {useLayoutEffect,useRef,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
type Conversation={id:string;title?:string;hits?:{id:string;snippet:string}[]};
type Props={rows:Conversation[];selectedId?:string;query:string;project:string;topics:{id:string;title:string}[];navigationBlocked:boolean;loading:boolean;pending:boolean;hasMore:boolean;icon:string;onNew:()=>void;onRefresh:()=>void;onQuery:(value:string)=>void;onProject:(value:string)=>void;onOpen:(id:string)=>void;onHit:(conversationId:string,turnId:string)=>void;onMore:()=>void};
export function HistoryPanel(props:Props){
 const [query,setQuery]=useState(props.query),[project,setProject]=useState(props.project),composing=useRef(false);
 useLayoutEffect(()=>{if(!composing.current)setQuery(props.query)},[props.query]);useLayoutEffect(()=>setProject(props.project),[props.project]);
 return <><button type="button" className="research-new-chat" disabled={props.navigationBlocked} onClick={props.onNew}><span className="row-icon" dangerouslySetInnerHTML={{__html:props.icon}}/><span className="row-label">新对话</span></button><div className="research-history-search"><input id="researchHistoryQuery" type="search" placeholder="搜索全部对话" aria-label="搜索全部对话" value={query} onInput={event=>{setQuery(event.currentTarget.value);if(!composing.current)props.onQuery(event.currentTarget.value)}} onCompositionStart={()=>{composing.current=true}} onCompositionEnd={event=>{composing.current=false;setQuery(event.currentTarget.value);props.onQuery(event.currentTarget.value)}}/><select aria-label="按研究项目筛选对话" value={project} onChange={event=>{setProject(event.target.value);props.onProject(event.target.value)}}><option value="">全部项目</option>{props.topics.map(topic=><option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></div><div className="research-history-head"><span>最近对话</span><button type="button" className="icon-button" aria-label="刷新对话记录" disabled={props.pending||props.loading} onClick={props.onRefresh}>↻</button></div><div className="research-history-list" role="list">{props.rows.map(row=><div key={row.id} className="research-history-row" role="listitem"><button type="button" className={'research-history-item'+(row.id===props.selectedId?' active':'')} title={row.title||'新对话'} aria-current={row.id===props.selectedId?'page':'false'} disabled={props.navigationBlocked} onClick={()=>props.onOpen(row.id)}>{row.title||'新对话'}</button></div>)}{!props.rows.length&&<p className="research-history-empty">{props.loading?'正在读取…':'还没有对话'}</p>}{props.rows.flatMap(row=>(row.hits||[]).map(hit=><button key={row.id+':'+hit.id} type="button" className="research-history-hit" disabled={props.navigationBlocked} onClick={()=>props.onHit(row.id,hit.id)}>{hit.snippet}</button>))}</div>{props.hasMore&&<button type="button" className="text-btn" disabled={props.loading||props.pending} onClick={props.onMore}>更多对话</button>}</>;
}
type Mounted={root:Root;observer:MutationObserver;connected:boolean};
const roots=new WeakMap<HTMLElement,Mounted>();
export function disposeHistoryPanel(host:HTMLElement){const view=roots.get(host);if(!view)return;roots.delete(host);view.observer.disconnect();view.root.unmount()}
export function mountHistoryPanel(host:HTMLElement,props:Props){
 let view=roots.get(host);
 if(!view){
  const root=createRoot(host);
  const mounted:Mounted={root,connected:host.isConnected,observer:new MutationObserver(records=>{
   if(records.some(record=>Array.from(record.addedNodes).some(node=>node===host||node.contains(host))))mounted.connected=true;
   if(host.isConnected)mounted.connected=true;else if(mounted.connected)disposeHistoryPanel(host);
  })};
  mounted.observer.observe(document.body,{childList:true,subtree:true});roots.set(host,mounted);view=mounted;
 }
 view.root.render(<HistoryPanel {...props}/>);
}
