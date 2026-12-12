import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {mountReact} from '../core/react-mount.jsx';
const compactViews=new Set(['notes','map','web','bulletin','journals','wechat']);
function InlineResearch({mount,onClose}){
 const content=useRef(null);
 useLayoutEffect(()=>mount(content.current),[mount]);
 return <section className="research-inline" role="dialog" aria-label="问问资料库" onKeyDown={e=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();e.stopPropagation();onClose()}}}>
  <header className="research-inline-heading"><strong>问问资料库</strong><button type="button" aria-label="收起资料库提问" onClick={onClose}>×</button></header>
  <div ref={content} className="research-inline-content"/>
 </section>;
}
/** One research session, displayed either in its page or in this non-modal surface. */
export function ResearchShortcut({store,sessionStore,mount}){
 const route=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 const session=useSyncExternalStore(sessionStore.subscribe,sessionStore.getSnapshot,sessionStore.getSnapshot);
 const scope=route.view+':'+session.epoch+':'+(session.user?.id||'');
 const available=compactViews.has(route.view)&&!session.expired;
 return available?<ScopedShortcut key={scope} mount={mount}/>:null;
}
function ScopedShortcut({mount}){
 const [expanded,setExpanded]=useState(false),trigger=useRef(null);
 const close=()=>{setExpanded(false);trigger.current?.focus()};
 return <><button ref={trigger} className="research-shortcut" type="button" aria-expanded={expanded} aria-controls="inlineResearch" onClick={()=>expanded?close():setExpanded(true)}>{expanded?'收起提问':'问问资料库'}</button>{expanded&&<div id="inlineResearch"><InlineResearch mount={mount} onClose={close}/></div>}</>;
}
export function mountResearchShortcut(document,store,sessionStore,mount){
 const host=document.createElement('div');host.className='research-shortcut-host';document.body.append(host);
 const dispose=mountReact(host,<ResearchShortcut store={store} sessionStore={sessionStore} mount={mount}/>);
 return ()=>{dispose();host.remove()};
}
