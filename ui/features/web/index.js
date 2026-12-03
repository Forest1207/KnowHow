import {renderReader,disposeReader} from './Reader.jsx';
// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
 let active=null;
 function webCanGoBack(){return host.webHistory.index>0}
 function webCanGoForward(){return host.webHistory.index>=0&&host.webHistory.index<host.webHistory.entries.length-1}
 function stepWebAddress(delta){
  if(delta<0?!webCanGoBack():!webCanGoForward())return;
  const entry=host.webHistory.entries[host.webHistory.index+delta];
  if(entry.mode==='window'){if(!host.showWebPage(entry.url))return;host.webProbe++;host.webHistory={...host.webHistory,index:host.webHistory.index+delta};host.render();return}
  host.webHistory={...host.webHistory,index:host.webHistory.index+delta};host.webShow(entry);
 }
 function reloadWebAddress(){const target=host.webTarget();if(!target)return;if(target.mode!=='window')host.webShow(target);else if(host.showWebPage(target.url))host.render()}
 function popoutWebAddress(){const target=host.webTarget();if(target&&host.showWebPage(target.url)){host.webProbe++;target.mode='window';host.render()}}
 function focusWebWindow(){if(host.webWindowOpen()){try{host.webWindow.focus?.()}catch{host.notify('无法切换到窗口，请在浏览器中选择该窗口',true)}}else popoutWebAddress()}
 function webReader(parent){
  active?.dispose();const root=host.el('div','web-reader-root');parent.append(root);
  const owner=host.session.user?.id,epoch=host.session.epoch,target=host.webTarget();let connected=root.isConnected,disposed=false;
  const current=()=>!disposed&&active?.root===root&&root.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='web'&&host.webTarget()===target;
  const copy=()=>{if(!target)return;const clipboard=globalThis.navigator?.clipboard;if(!clipboard){host.notify('无法复制网址',true);return}Promise.resolve().then(()=>{if(current())return clipboard.writeText(target.url)}).then(()=>{if(current())host.notify('已复制网址')},()=>{if(current())host.notify('无法复制网址',true)})};
  const act=(action,value)=>{if(!current())return;if(action==='address')host.openWebAddress(value);if(action==='back')stepWebAddress(-1);if(action==='forward')stepWebAddress(1);if(action==='reload')reloadWebAddress();if(action==='popout')popoutWebAddress();if(action==='focus')focusWebWindow();if(action==='copy')copy();if(action==='close'){host.clearWebReader();host.render()}};
  const paint=()=>renderReader(root,{target,back:webCanGoBack(),forward:webCanGoForward(),icons:host.icons,sandbox:host.WEB_FRAME_SANDBOX,expired:host.session.expired,popupOpen:host.webWindowOpen(),popupStatus:host.webWindowStatus(),externalURL:host.safeURL(target?.url),current,act});
  const focus=()=>{if(current())paint()};
  const observer=new MutationObserver(()=>{if(root.isConnected)connected=true;else if(connected)view.dispose()});observer.observe(document.body,{childList:true,subtree:true});
  const view={root,dispose(){if(disposed)return;disposed=true;window.removeEventListener('focus',focus);observer.disconnect();disposeReader(root);root.remove();if(active===view)active=null}};
  active=view;window.addEventListener('focus',focus);paint();return view.dispose;
 }
 return {webReader};
}
