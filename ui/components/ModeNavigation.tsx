import {useSyncExternalStore} from 'react';
import {createRoot,Root} from 'react-dom/client';
import {routeStore} from '../core/store';
type Mode={label:string;views:string[]};
type Props={modes:Record<string,Mode>;icons:Record<string,string>;onNavigate:(mode:string)=>void};
const roots=new WeakMap<HTMLElement,Root>();
function ModeNavigation({modes,icons,onNavigate}:Props){
 const route=useSyncExternalStore(routeStore.subscribe,routeStore.getSnapshot);
 const current=Object.keys(modes).find(key=>modes[key].views.includes(route.view))||'organize';
 return <>{Object.entries(modes).map(([key,mode],index)=><button key={key} type="button" role="tab" aria-selected={key===current} tabIndex={key===current?0:-1} aria-keyshortcuts={'Alt+'+(index+1)} className={'rail-button'+(key===current?' active':'')} data-label={mode.label+'  Alt+'+(index+1)} onClick={()=>onNavigate(key)} onKeyDown={event=>{
  const keys=Object.keys(modes);let next=index;
  if(event.key==='ArrowDown')next=(index+1)%keys.length;else if(event.key==='ArrowUp')next=(index+keys.length-1)%keys.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=keys.length-1;else return;
  event.preventDefault();onNavigate(keys[next]);(event.currentTarget.parentElement?.children[next] as HTMLElement)?.focus();
 }}><span className="row-icon" dangerouslySetInnerHTML={{__html:icons[key]}}/><span className="sr-only">{mode.label}</span></button>)}</>;
}
export function mountNavigation(container:HTMLElement|null,props:Props){if(!container)return;let root=roots.get(container);if(!root){root=createRoot(container);roots.set(container,root)}root.render(<ModeNavigation {...props}/>)}
