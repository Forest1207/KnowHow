export function createResearchComposer(host,ports){
function answerStylePicker(){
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
  const item=host.btn(label,()=>{host.researchAnswerStyle=value;sync();menu.hidePopover();trigger.focus()},'answer-style-item');
  item.setAttribute('role','menuitemradio');item.tabIndex=-1;menu.append(item);return item;
 });
 function sync(){
  const index=choices.findIndex(([value])=>value===host.researchAnswerStyle);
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
 const dock=host.el('div','research-dock'),form=host.el('section','composer research-composer');form.id='researchForm';const question=host.el('textarea','research-query');question.id='researchQuestion';question.value=host.researchQuestion;question.rows=1;question.maxLength=2000;question.placeholder=host.researchStage==='responding'?'输入下一条消息':'发送消息';question.setAttribute('aria-label','研究问题');question.disabled=host.researchNavigationBlocked()||host.researchLoading;question.oninput=()=>{host.researchQuestion=question.value;host.researchMode='auto';const go=host.$('#aiResearchSearch');if(go)go.disabled=!host.researchActiveJob&&(host.researchPending||host.researchLoading||!(host.researchQuestion.trim()||host.researchFile))};question.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault?.();ports.aiResearchSearch()}};form.append(question);
 if(host.researchStage==='reading')form.prepend(host.el('div','research-file research-status','正在读取文件…'));
 if(host.researchFile){const chip=host.el('div','research-file');chip.append(host.el('span','research-file-icon',/\.pdf$/i.test(host.researchFile.name)?'PDF':'TXT'),host.el('span','research-file-name',host.researchFile.name));const x=host.btn('×',()=>{host.researchFile=null;host.researchRefresh()},'icon-button');x.setAttribute('aria-label','移除文件 '+host.researchFile.name);x.disabled=host.researchPending;chip.append(x);form.prepend(chip)}
 const bar=host.el('div','composer-actions research-bar'),addWrap=host.el('div','research-menu-wrap'),add=host.btn('＋',()=>{host.researchMenu=host.researchMenu==='add'?'':'add';host.researchRefresh()},'icon-button research-add');add.id='researchAdd';add.setAttribute('aria-label','添加');add.setAttribute('aria-expanded',String(host.researchMenu==='add'));add.disabled=host.researchPending;addWrap.append(add);
 const picker=host.el('input');picker.type='file';picker.hidden=true;picker.accept='.pdf,.txt,.md,.tex,.bib,application/pdf,text/plain,text/markdown';picker.id='researchFileInput';picker.onchange=()=>{const file=picker.files?.[0];picker.value='';if(file)ports.attachResearchFile(file)};addWrap.append(picker);
 if(host.researchMenu==='add'){const menu=host.el('div','research-menu');const up=host.btn('',()=>{host.researchMenu='';host.researchRefresh();host.$('#researchFileInput')?.click?.()},'research-menu-item');up.id='researchUpload';host.append(up,host.el('span','research-menu-glyph','⎘'),host.el('span','','上传文件'));menu.append(up);addWrap.append(menu)}
 const modelWrap=host.el('div','research-menu-wrap research-model-wrap'),active=host.researchProviders?.find(p=>p.active),model=host.btn(active?active.model:'选择模型',()=>{host.researchMenu=host.researchMenu==='model'?'':'model';if(host.researchMenu==='model')ports.loadResearchProviders();host.researchRefresh()},'research-model');model.id='researchModel';model.setAttribute('aria-label','AI 模型');model.setAttribute('aria-expanded',String(host.researchMenu==='model'));model.disabled=host.researchPending;modelWrap.append(model);
 if(host.researchMenu==='model'){const menu=host.el('div','research-menu');if(!host.researchProviders)menu.append(host.el('p','hint','正在读取…'));else{host.researchProviders.filter(p=>p.hasKey).forEach(p=>{const item=host.btn('',()=>ports.switchResearchProvider(p),'research-menu-item'+(p.active?' active':''));host.append(item,host.el('span','research-menu-label',p.model),host.el('span','research-menu-value',p.name+(p.active?' ✓':'')));menu.append(item)});if(!host.researchProviders.some(p=>p.hasKey))menu.append(host.el('p','hint','还没有可用的 AI 服务'))}const manage=host.btn('管理 AI 服务…',()=>{host.researchMenu='';host.researchRefresh();window.openSettingsPanel?.('ai')},'research-menu-item research-menu-manage');menu.append(manage);modelWrap.append(menu)}
 const answerStyle=answerStylePicker();
 const go=host.btn(host.researchActiveJob?'■':host.researchPending?'…':'↑',()=>host.researchActiveJob?ports.stopResearchJob():ports.aiResearchSearch(),'send-button');go.id='aiResearchSearch';go.setAttribute('aria-label',host.researchActiveJob?'停止生成':'发送消息并使用配置的模型');go.disabled=!host.researchActiveJob&&(host.researchPending||host.researchLoading||!(host.researchQuestion.trim()||host.researchFile));const options=host.el('details','research-composer-options');options.append(host.el('summary','','模型与回答方式'),modelWrap,answerStyle);host.append(bar,addWrap,options,go);form.append(bar);
 const binding=host.researchConversation?.projectBinding||host.projectRequest().projectBinding;if(binding){const project=host.workspace.data.topics.find(t=>t.id===binding.id);form.prepend(host.el('p','research-focus-summary',[project?.title,project?.project?.questions?.find(q=>q.id===binding.questionId)?.text].filter(Boolean).join(' · ')))}
 if(host.researchConversation?.attachment&&!host.researchFile){const attachment=host.researchConversation.attachment;form.prepend(host.el('p','research-focus-summary','附件：'+(attachment.fileName||attachment.name||'文字摘录')))}
 if(host.researchFocus.size){const focus=host.el('div','research-focus-summary'),chip=host.el('span','research-focus-chip'),clear=host.btn('×',()=>{host.researchFocus.clear();host.researchRefresh()},'icon-button');clear.setAttribute('aria-label','取消关注全部文献');chip.append(host.el('span','',`关注 ${host.researchFocus.size} 篇文献`),clear);focus.append(chip);form.prepend(focus)}
 go.disabled=!host.researchActiveJob&&(host.researchPending||host.researchLoading||!(host.researchQuestion.trim()||host.researchFile));dock.append(form);if(!host.researchProviders&&!host.researchProviderLoading)void ports.loadResearchProviders();
return dock;
}
return {renderComposer,answerStylePicker};
}
