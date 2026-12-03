import {useLayoutEffect,useRef,useState} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Panel({entries,onSelect,onClose,onBack,onReady,focusRequest,label,submenu=false}){
 const panel=useRef(null),buttons=useRef([]),[open,setOpen]=useState(null);
 useLayoutEffect(()=>{onReady?.(panel.current);if(focusRequest)buttons.current.find(button=>button&&!button.disabled)?.focus()},[focusRequest,onReady]);
 const openSub=(index,focus)=>{if(!entries[index]?.disabled)setOpen({index,focus})};
 const keyDown=event=>{const enabled=buttons.current.filter(button=>button&&!button.disabled),index=enabled.indexOf(event.target),at=buttons.current.indexOf(event.target);
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();event.stopPropagation();const next=event.key==='Home'?0:event.key==='End'?enabled.length-1:event.key==='ArrowDown'?(index+1)%enabled.length:(index<0?enabled.length-1:(index-1+enabled.length)%enabled.length);enabled[next]?.focus()}
  else if(event.key==='ArrowRight'&&entries[at]?.children){event.preventDefault();event.stopPropagation();openSub(at,true)}
  else if(onBack&&['ArrowLeft','Escape'].includes(event.key)){event.preventDefault();event.stopPropagation();onBack()}
  else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose(true)}
  else if(event.key==='Tab')onClose(true);
 };
 return <div ref={panel} role={submenu?'menu':'none'} aria-label={submenu?label:undefined} className={submenu?'note-context-menu note-context-submenu':undefined} onKeyDown={keyDown} onMouseDown={event=>event.preventDefault()}>
  {entries.map((entry,index)=>{
   if(!entry)return <div className="note-context-separator" role="separator" key={index}/>;
   const expanded=open?.index===index;
   const button=<button type="button" ref={node=>{buttons.current[index]=node}} tabIndex={-1} disabled={!!entry.disabled} data-ui-disabled={String(!!entry.disabled)} role={entry.checked===undefined?'menuitem':'menuitemradio'} aria-checked={entry.checked} aria-haspopup={entry.children?'menu':undefined} aria-expanded={entry.children?expanded:undefined} className={'note-context-item'+(entry.danger?' danger':'')+(entry.checked?' checked':'')+(entry.children?' has-sub':'')} onFocus={()=>{if(open&&open.index!==index)setOpen(null)}} onClick={()=>entry.children?openSub(index,true):onSelect(entry)}><span>{entry.label}</span>{entry.children?<span className="note-context-arrow">›</span>:(entry.hint||entry.checked)&&<span className="note-context-hint">{entry.checked?'✓':entry.hint}</span>}</button>;
   return entry.children?<div key={index} className={'note-context-group'+(expanded?' open':'')} onMouseEnter={()=>openSub(index,false)} onMouseLeave={()=>setOpen(null)}>{button}{expanded&&<Panel entries={entry.children} label={entry.label} submenu onSelect={onSelect} onClose={onClose} focusRequest={open.focus?open:null} onBack={()=>{setOpen(null);buttons.current[index]?.focus()}} onReady={node=>{node.style.top='-6px';const rect=node.getBoundingClientRect(),height=window.innerHeight||800;node.style.top=(-6+Math.max(8-rect.top,Math.min(0,height-8-rect.bottom)))+'px'}}/>}</div>:<div key={index}>{button}</div>;
  })}
 </div>;
}
export function createNoteContextController(runtime){
 let active=null;
 function close(restore=true){const scope=active;if(!scope)return;const valid=scope.valid();active=null;runtime.noteMenu=null;document.removeEventListener('mousedown',scope.outside,true);window.removeEventListener('resize',scope.resize);scope.observer.disconnect();scope.host?.classList.remove('menu-open');unmountReact(scope.node);scope.node.remove();if(restore&&valid){if(scope.restore)scope.restore();else if(scope.host?.isConnected)scope.host.focus?.()}}
 function show(event,label,entries,anchor,extra={}){
  close(false);event?.preventDefault?.();const owner=runtime.session.user?.id,epoch=runtime.session.epoch,draft=runtime.noteDraft,generation=draft?.generation;
  const node=runtime.el('div','note-context-menu');node.setAttribute('role','menu');node.setAttribute('aria-label',label);document.body.append(node);
  const scope={node,...extra};active=scope;runtime.noteMenu=scope;
  scope.valid=()=>active===scope&&node.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&runtime.route.view==='notes'&&runtime.noteDraft===draft&&draft?.generation===generation&&(!extra.current||extra.current());
  scope.outside=event=>{if(!node.contains(event.target))close(false)};scope.resize=()=>close();scope.observer=new MutationObserver(()=>{if(active===scope&&(!node.isConnected||anchor&&!anchor.isConnected))close(false)});scope.observer.observe(document.body,{childList:true,subtree:true});document.addEventListener('mousedown',scope.outside,true);window.addEventListener('resize',scope.resize);scope.host?.classList.add('menu-open');
  const rect=anchor?.getBoundingClientRect?.(),x=event?.clientX||rect?.left||0,y=event?.clientY||rect?.bottom||0;
  const select=entry=>{if(!scope.valid()){if(active===scope)close(false);return}if(entry.disabled)return;close(true);entry.action?.()};
  mountReact(node,<Panel entries={entries} onSelect={select} onClose={close} focusRequest={scope} onReady={()=>{const width=node.offsetWidth||220,height=node.offsetHeight||entries.length*32,vw=window.innerWidth||1280,vh=window.innerHeight||800;node.style.left=Math.max(8,Math.min(x,vw-width-8))+'px';node.style.top=Math.max(8,Math.min(y,vh-height-8))+'px';node.classList.toggle('flip',Math.min(x,vw-width-8)+width*2+8>vw)}}/>);
  return node;
 }
 return {show,close};
}
