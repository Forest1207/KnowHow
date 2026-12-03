import {useLayoutEffect,useRef,useState} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function MenuPanel({entries,icons,blocked,onSelect,onClose,onBack,onReady,focusRequest,submenu=false,label}){
 const panel=useRef(null),buttons=useRef([]),[open,setOpen]=useState(null);
 useLayoutEffect(()=>{onReady?.(panel.current);if(focusRequest)(buttons.current.find(button=>button&&!button.disabled)||panel.current).focus()},[focusRequest,onReady]);
 const openSub=(index,focus)=>{if(!buttons.current[index]?.disabled)setOpen({index,focus})};
 function keyDown(event){
  const enabled=buttons.current.filter(button=>button&&!button.disabled),index=enabled.indexOf(event.target);
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
   event.preventDefault();event.stopPropagation();const next=event.key==='Home'?0:event.key==='End'?enabled.length-1:event.key==='ArrowDown'?(index+1)%enabled.length:(index<0?enabled.length-1:(index-1+enabled.length)%enabled.length);enabled[next]?.focus();
  }else if(event.key==='ArrowRight'){
   const at=buttons.current.indexOf(event.target);if(entries[at]?.children){event.preventDefault();event.stopPropagation();openSub(at,true)}
  }else if(event.key==='ArrowLeft'&&onBack){event.preventDefault();event.stopPropagation();onBack()}
  else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose(true)}
  else if(event.key==='Tab')onClose(true);
 }
 return <div ref={panel} role={submenu?'menu':'none'} aria-label={submenu?label:undefined} className={submenu?'library-context-submenu':undefined} tabIndex={-1} onKeyDown={keyDown}>
  {entries.map((entry,index)=>{
   if(!entry)return <div key={index} className="library-context-separator" role="separator"/>;
   const disabled=Boolean(blocked||entry.disabled),expanded=open?.index===index;
   const button=<button ref={node=>{buttons.current[index]=node}} type="button" role="menuitem" tabIndex={-1} className={'library-context-item'+(entry.danger?' library-danger':'')} disabled={disabled} data-ui-disabled={String(disabled)} aria-haspopup={entry.children?'menu':undefined} aria-expanded={entry.children?expanded:undefined}
    onFocus={()=>{if(open&&open.index!==index)setOpen(null)}} onClick={()=>entry.children?openSub(index,true):onSelect(entry)}>
    <span className={'library-glyph library-glyph-'+(entry.icon||'file')} aria-hidden="true" dangerouslySetInnerHTML={{__html:icons[entry.icon||'file']||icons.file}}/><span className="library-context-label">{entry.label}</span>{entry.children&&<span className="library-context-arrow">›</span>}
   </button>;
   if(!entry.children)return <div key={index}>{button}</div>;
   return <div key={index} className="library-context-group" onMouseEnter={()=>openSub(index,false)} onMouseLeave={()=>setOpen(value=>value?.index===index?null:value)}>{button}{expanded&&<MenuPanel entries={entry.children} icons={icons} blocked={blocked} onSelect={onSelect} onClose={onClose} submenu label={entry.label} focusRequest={open.focus?open:null}
    onBack={()=>{setOpen(null);buttons.current[index]?.focus()}}
    onReady={node=>{const anchor=buttons.current[index].getBoundingClientRect(),box=node.getBoundingClientRect(),width=box.width||264,height=box.height||entry.children.length*34,vw=window.innerWidth,vh=window.innerHeight;const left=anchor.right+width<=vw-8?anchor.right-2:anchor.left-width+2;node.style.left=Math.max(8,Math.min(left,vw-width-8))+'px';node.style.top=Math.max(8,Math.min(anchor.top-6,vh-height-8))+'px'}}/>}</div>;
  })}
 </div>;
}
export function createLibraryContextController(runtime){
 let active=null;
 function closeCollectionMenu(restoreFocus=false){
  if(!active)return;const old=active;active=null;document.removeEventListener('pointerdown',old.outside);window.removeEventListener('resize',old.resize);unmountReact(old.menu);old.menu.remove();if(restoreFocus&&old.origin?.isConnected)old.origin.focus?.();
 }
 function showLibraryContext(event,label,entries,origin=event?.currentTarget){
  event?.preventDefault?.();event?.stopPropagation?.();closeCollectionMenu();
  const owner=runtime.session.user?.id,epoch=runtime.session.epoch,revision=runtime.workspace.revision,navigation=runtime.libraryNavigationKey();
  const menu=runtime.el('div','collection-context library-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label',label);menu.tabIndex=-1;
  const focusOrigin=origin?.tagName?.toLowerCase()==='div'?origin.querySelector?.('button')||origin:origin;
  const scope={menu,origin:focusOrigin};active=scope;
  scope.outside=event=>{if(!menu.contains(event.target))closeCollectionMenu()};scope.resize=()=>closeCollectionMenu(true);
  document.body.append(menu);document.addEventListener('pointerdown',scope.outside);window.addEventListener('resize',scope.resize);
  const valid=()=>active===scope&&menu.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
  const onSelect=entry=>{
   if(!valid()){if(active===scope)closeCollectionMenu();return}
   if(entry.disabled||runtime.workspace.busy)return;
   if(runtime.workspace.revision!==revision||runtime.libraryNavigationKey()!==navigation){closeCollectionMenu(true);runtime.notify('资料已变化，请重新打开菜单',true);return}
   closeCollectionMenu(true);entry.action?.();
  };
  const names=new Set(['file']);const collect=rows=>{for(const entry of rows)if(entry){names.add(entry.icon||'file');if(entry.children)collect(entry.children)}};collect(entries);
  const icons=Object.fromEntries([...names].map(name=>[name,runtime.libraryGlyph(name).innerHTML]));
  const anchor=origin?.getBoundingClientRect?.(),x=event?.clientX||anchor?.left||8,y=event?.clientY||anchor?.bottom||8;
  mountReact(menu,<MenuPanel entries={entries} icons={icons} blocked={runtime.workspace.busy||runtime.session.expired} onSelect={onSelect} onClose={closeCollectionMenu} focusRequest={scope} onReady={()=>{
   if(!valid())return;const box=menu.getBoundingClientRect(),width=box.width||264,height=box.height||entries.length*34;
   menu.style.left=Math.max(8,Math.min(x,(window.innerWidth||1000)-width-8))+'px';menu.style.top=Math.max(8,Math.min(y,(window.innerHeight||700)-height-8))+'px';
  }}/>);
  return menu;
 }
 return {showLibraryContext,closeCollectionMenu};
}
