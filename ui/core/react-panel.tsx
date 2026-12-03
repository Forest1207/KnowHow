import {type ReactNode} from 'react';
import {createRoot,type Root} from 'react-dom/client';
type Panel={root:Root;observer:MutationObserver;connected:boolean;version:number};
const panels=new WeakMap<HTMLElement,Panel>();
export function disposePanel(host:HTMLElement){const panel=panels.get(host);if(!panel)return;panels.delete(host);panel.observer.disconnect();panel.root.unmount()}
/** Reuse panel roots while mounted, invalidate old callbacks and release detached panels. */
export function renderPanel(host:HTMLElement,render:(current:()=>boolean)=>ReactNode){
 let panel=panels.get(host);
 if(!panel){
  const view:Panel={root:createRoot(host),connected:host.isConnected,version:0,observer:new MutationObserver(records=>{
   if(records.some(record=>Array.from(record.addedNodes).some(node=>node===host||node.contains(host))))view.connected=true;
   if(host.isConnected)view.connected=true;else if(view.connected&&panels.get(host)===view)disposePanel(host);
  })};view.observer.observe(document.body,{childList:true,subtree:true});panels.set(host,view);panel=view;
 }
 const view=panel,version=++view.version,current=()=>host.isConnected&&panels.get(host)===view&&view.version===version;
 view.root.render(render(current));return ()=>{if(panels.get(host)===view&&view.version===version)disposePanel(host)};
}
