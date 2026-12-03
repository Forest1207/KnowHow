// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
function webCanGoBack(){return host.webHistory.index>0}
function webCanGoForward(){return host.webHistory.index>=0&&host.webHistory.index<host.webHistory.entries.length-1}
function stepWebAddress(delta){
 if(host.session.expired||host.workspace.busy||!Number.isInteger(delta)||Math.abs(delta)!==1)return;
 if(delta<0?!webCanGoBack():!webCanGoForward())return;
 const entry=host.webHistory.entries[host.webHistory.index+delta];
 if(entry.mode==='window'){if(!host.showWebPage(entry.url))return;host.webProbe++;host.webHistory={...host.webHistory,index:host.webHistory.index+delta};host.render();return}
 host.webHistory={...host.webHistory,index:host.webHistory.index+delta};host.webShow(entry);
}
function reloadWebAddress(){if(host.session.expired||host.workspace.busy)return;const target=host.webTarget();if(!target)return;if(target.mode!=='window')host.webShow(target);else if(host.showWebPage(target.url))host.render()}
function popoutWebAddress(){if(host.session.expired||host.workspace.busy)return;const target=host.webTarget();if(target&&host.showWebPage(target.url)){host.webProbe++;target.mode='window';host.render()}}
function focusWebWindow(){if(host.webWindowOpen()){try{host.webWindow.focus?.()}catch{host.notify('无法切换到窗口，请在浏览器中选择该窗口',true)}}else popoutWebAddress()}
function copyWebAddress(){const target=host.webTarget(),clipboard=globalThis.navigator?.clipboard;if(!target)return;if(!clipboard){host.notify('无法复制网址',true);return}clipboard.writeText(target.url).then(()=>host.notify('已复制网址'),()=>host.notify('无法复制网址',true))}
function webIconButton(icon,label,id,fn){const b=host.btn('',fn,'web-icon');b.innerHTML=icon;b.id=id;b.setAttribute('aria-label',label);b.title=label;return b}
function webMenu(target){
 const menu=host.el('details','web-menu'),summary=host.el('summary','web-icon');summary.innerHTML=host.icons.more;summary.setAttribute('aria-label','更多操作');summary.title='更多操作';menu.append(summary);
 const list=host.el('div','web-menu-list'),item=(label,fn,id)=>{const b=host.btn(label,()=>{menu.open=false;fn()},'text-btn');b.disabled=!target;if(id)b.id=id;return b};
 host.append(list,item('重新加载',reloadWebAddress,'webMenuReload'),item('复制 URL',copyWebAddress,'webCopy'),item('在新窗口打开',popoutWebAddress,'webMenuPopout'));
 if(target){const tab=host.link('在新标签页打开',target.url);tab.id='webExternal';tab.className='web-external';tab.referrerPolicy='no-referrer';tab.onclick=()=>{menu.open=false};list.append(tab)}
 host.append(list,host.el('div','web-menu-separator'),item('关闭网页',()=>{host.clearWebReader();host.render()},'webClose'));
 menu.append(list);return menu
}
function webReader(p){
 const target=host.webTarget(),url=target?.url;
 const form=host.el('form','web-toolbar'),input=host.el('input');
 input.id='webAddress';input.type='text';input.inputMode='url';input.placeholder='输入网址，如 example.com';input.value=url||'';input.autocomplete='off';input.spellcheck=false;input.enterKeyHint='go';
 input.setAttribute('aria-label','要打开的 HTTPS 地址');
 const back=webIconButton(host.icons.back,'上一个提交的地址','webBack',()=>stepWebAddress(-1)),forward=webIconButton(host.icons.forward,'下一个提交的地址','webForward',()=>stepWebAddress(1));
 back.disabled=!webCanGoBack();forward.disabled=!webCanGoForward();
 const reload=webIconButton(host.icons.reload,'重新加载','webReload',reloadWebAddress);reload.disabled=!target;
 const popout=webIconButton(host.icons.popout,'在新窗口打开','webPopout',popoutWebAddress);popout.disabled=!target;
 form.onsubmit=event=>{event.preventDefault();host.openWebAddress(input.value)};
 host.append(form,host.append(host.el('div','web-controls'),back,forward,reload),input,popout,webMenu(target));const shell=host.el('div','web-shell');shell.append(form);
 if(url&&!host.session.expired&&target.mode==='frame'){
  const frame=host.el('iframe','web-frame');frame.id='webFrame';frame.src=url;frame.title='网页：'+url;frame.referrerPolicy='no-referrer';frame.setAttribute('sandbox',host.WEB_FRAME_SANDBOX);frame.setAttribute('allow','fullscreen');
  shell.append(frame);p.append(shell);return
 }
 const panel=host.el('div','web-empty');
 if(!url||host.session.expired)panel.append(host.el('p','','输入网址后按回车打开网页'));
 else if(target.mode==='checking')panel.append(host.el('p','','正在打开…'));
 else{const open=host.webWindowOpen(),status=host.el('p','web-hint',host.webWindowStatus());status.id='webPopupStatus';host.append(panel,host.el('p','web-current',url),status,host.btn(open?'切换到窗口':'在新窗口打开',focusWebWindow,'outline'))}
 shell.append(panel);p.append(shell);
}
return {webReader};
}
