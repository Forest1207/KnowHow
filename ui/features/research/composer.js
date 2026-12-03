import {mountComposer} from './Composer.jsx';
export function createResearchComposer(host,ports){
function answerStylePicker(current=()=>true){
 const choices=[['auto','自动'],['direct','直接回答'],['teach','教学讲解'],['research','研究分析'],['execute','执行协作']];
 const wrap=host.el('div','research-menu-wrap answer-style-picker');
 const trigger=host.btn('',()=>{},'research-model research-mode');
 trigger.id='researchAnswerStyle';
 trigger.disabled=host.researchPending||host.researchLoading;
 trigger.setAttribute('aria-haspopup','menu');
 trigger.setAttribute('aria-controls','researchAnswerStyleMenu');
 trigger.setAttribute('aria-expanded','false');
 const menu=host.el('div','answer-style-menu');
 menu.id='researchAnswerStyleMenu';
 menu.setAttribute('popover','auto');menu.setAttribute('role','menu');menu.setAttribute('aria-label','回答方式');
 const items=choices.map(([value,label])=>{
  const item=host.btn(label,()=>{if(!current())return;host.researchAnswerStyle=value;sync();menu.hidePopover();trigger.focus()},'answer-style-item');
  item.setAttribute('role','menuitemradio');item.tabIndex=-1;menu.append(item);return item;
 });
 function sync(){
  const index=Math.max(0,choices.findIndex(([value])=>value===host.researchAnswerStyle));
  trigger.textContent=choices[index][1];trigger.setAttribute('aria-label','回答方式，当前为'+choices[index][1]);
  items.forEach((item,i)=>item.setAttribute('aria-checked',String(i===index)));
 }
 function position(){
  const anchor=trigger.getBoundingClientRect(),gap=6,edge=8;
  const above=anchor.top-gap-edge,below=innerHeight-anchor.bottom-gap-edge;
  const up=above>=menu.scrollHeight||above>=below;
  menu.style.maxHeight=Math.max(0,up?above:below)+'px';
  menu.style.top=(up?Math.max(edge,anchor.top-gap-menu.offsetHeight):anchor.bottom+gap)+'px';
  menu.style.left=Math.max(edge,Math.min(anchor.right-menu.offsetWidth,document.documentElement.clientWidth-menu.offsetWidth-edge))+'px';
 }
 function open(){
  menu.showPopover();position();menu.querySelector('[aria-checked="true"]').focus({preventScroll:true});
 }
 trigger.onclick=null;trigger.popoverTargetElement=menu;trigger.popoverTargetAction='toggle';
 menu.addEventListener('toggle',e=>{if(e.newState==='open'&&menu.matches(':popover-open')){position();menu.querySelector('[aria-checked="true"]').focus({preventScroll:true})}});
 trigger.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();open()}};
 menu.onkeydown=e=>{
  const index=items.indexOf(document.activeElement);
  if(e.key==='Escape'||e.key==='Tab'){
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation()}
   menu.hidePopover();trigger.focus();return;
  }
  const next={ArrowDown:(index+1)%items.length,ArrowUp:(index+items.length-1)%items.length,Home:0,End:items.length-1}[e.key];
  if(next!==undefined){e.preventDefault();items[next].focus()}
 };
 let events=null,observer=null;
 function cleanup(){events?.abort();observer?.disconnect();events=observer=null}
 menu.addEventListener('beforetoggle',e=>{
  const opened=e.newState==='open';trigger.setAttribute('aria-expanded',String(opened));cleanup();
  if(opened){
   events=new AbortController();window.addEventListener('resize',position,{signal:events.signal});
   document.addEventListener('scroll',position,{capture:true,signal:events.signal});
   observer=new MutationObserver(()=>{if(!wrap.isConnected)cleanup()});
   observer.observe(document.querySelector('#content'),{childList:true,subtree:true});
  }
 });
 sync();wrap.append(trigger,menu);return wrap;
}
function renderComposer(){
 const dock=host.el('div','research-dock');
 mountComposer(dock,host,ports,answerStylePicker);
 if(!host.researchProviders&&!host.researchProviderLoading)void ports.loadResearchProviders();
 return dock;
}
return {renderComposer,answerStylePicker};
}
