// Explicit runtime ports keep this component independently testable.
export function createFilePicker(runtime){
let macFileDialog=null,macFileInput=null,macFileItem=null,macFileChosen=null,macFileSubmit=null,macFileOwner=null,macSelectedAttachment=null;
let pickerEpoch=null;const submitting=new WeakSet();
function closeMacFilePicker(){const dialog=macFileDialog;macFileDialog=null;macFileInput=null;macFileItem=null;macFileChosen=null;macFileSubmit=null;macFileOwner=null;macSelectedAttachment=null;try{dialog?.close()}catch{}dialog?.remove?.();document.body.classList?.remove?.('mac-file-open')}
function fileTypeLabel(file){const name=String(file?.name||''),type=String(file?.type||file?.mime||'');if(/\.pdf$/i.test(name)||type==='application/pdf')return 'PDF 文档';if(/\.(png|jpe?g)$/i.test(name)||type.startsWith('image/'))return '图片';if(/\.md$/i.test(name))return 'Markdown';if(/\.txt$/i.test(name)||type.startsWith('text/'))return '文本';const ext=name.split('.').pop();return ext&&ext!==name?ext.toUpperCase()+' 文件':'未知类型'}
function fileDateLabel(value){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})}
async function submitMacFile(){
 const file=macFileChosen,item=macFileItem,submit=macFileSubmit,dialog=macFileDialog,owner=macFileOwner,epoch=pickerEpoch;
 const sameSession=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 const active=()=>macFileDialog===dialog&&macFileChosen===file&&sameSession();
 if(!file||!item||runtime.workspace.busy||!active()||submitting.has(dialog))return false;
 submitting.add(dialog);dialog.setAttribute('aria-busy','true');
 try{
  if(submit){const saved=await submit(file,active);if(saved&&active())closeMacFilePicker();return Boolean(saved)}
  if(!runtime.workspace.data.items.some(x=>x.id===item.id)&&!String(item.title||'').trim()){runtime.notify('请先填写标题，再上传附件',true);return false}
  if(runtime.libraryDrafts.get(item.id)?.dirty||!runtime.workspace.data.items.some(x=>x.id===item.id)){
   if(!await runtime.saveLibraryDraft(item.id)){if(active())runtime.notify('草稿尚未保存，请重试',true);return false}
  }
  if(!active())return false;
  const saved=await runtime.uploadAttachment(item.id,file);
  if(saved&&active())closeMacFilePicker();
  if(sameSession())runtime.renderLibraryResults();return Boolean(saved);
 }catch(error){if(active())runtime.notify(error.message||'文件操作未完成，请重试',true);return false}
 finally{submitting.delete(dialog);if(dialog.isConnected)dialog.setAttribute('aria-busy','false')}
}
function openMacFilePicker(item,{onSubmit=null}={}){
 if(!item||runtime.workspace.busy||runtime.session.expired||!runtime.workspace.data)return;closeMacFilePicker();macFileItem=item;macFileSubmit=onSubmit;macFileOwner=runtime.session.user?.id;pickerEpoch=runtime.session.epoch;const owner=macFileOwner,epoch=pickerEpoch;
 const dialog=runtime.el('dialog','mac-file-dialog'),active=()=>macFileDialog===dialog&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;dialog.id='macFileDialog';dialog.setAttribute('aria-label','最近使用');
 const window=runtime.el('div','mac-file-window'),titlebar=runtime.el('div','mac-file-titlebar'),lights=runtime.el('div','reader-lights');
 const closeLight=runtime.btn('',closeMacFilePicker,'reader-light reader-light-close');closeLight.setAttribute('aria-label','关闭文件选择');
 lights.append(closeLight,runtime.el('span','reader-light reader-light-min'),runtime.el('span','reader-light reader-light-max'));
 titlebar.append(lights,runtime.el('span','mac-file-title','最近使用'),runtime.el('span','mac-file-title-spacer'));
 const input=runtime.el('input');input.type='file';input.hidden=true;input.accept='.pdf,.png,.jpg,.jpeg,.txt,.md,application/pdf,image/png,image/jpeg,text/plain,text/markdown';macFileInput=input;
 const toolbar=runtime.el('div','mac-file-toolbar');
 const search=runtime.el('input');search.type='search';search.placeholder='搜索最近文件';search.setAttribute('aria-label','搜索最近文件');
 const add=runtime.btn('',()=>{if(active())input.click()},'mac-file-add');add.title='从电脑选择文件';add.setAttribute('aria-label','从电脑选择文件');add.innerHTML=runtime.svg('<path d="M12 5v14M5 12h14"/>');
 toolbar.append(search,add);
 const body=runtime.el('div','mac-file-body'),side=runtime.el('aside','mac-file-sidebar'),main=runtime.el('section','mac-file-main');
 const sideRow=(label,path,active=false)=>{const row=runtime.el('div','mac-file-side-item'+(active?' active':''));const icon=runtime.el('span','mac-file-side-icon');icon.innerHTML=runtime.svg(path);runtime.append(row,icon,runtime.el('span','',label));return row};
 runtime.append(side,sideRow('最近使用','<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',true),runtime.el('div','mac-file-side-title','个人收藏'),sideRow('我的文库','<path d="M4 5h4v14H4zM10 5h4v14h-4zM17 6l3 1-3 13-3-1z"/>'),runtime.el('div','mac-file-side-title','当前资料'),runtime.el('strong','mac-file-current',item.title||'未命名条目'),runtime.el('p','hint',(item.attachments||[]).length+' 个附件'));
 const table=runtime.el('table','mac-file-table'),thead=runtime.el('thead'),head=runtime.el('tr');for(const label of ['名称','种类','上次打开日期'])head.append(runtime.el('th','',label));thead.append(head);const tbody=runtime.el('tbody');table.append(thead,tbody);
 const empty=runtime.el('p','mac-file-empty','没有最近文件');
 runtime.append(main,table,empty);
 const footer=runtime.el('div','mac-file-footer'),nameField=runtime.el('label','mac-file-field','文件名'),name=runtime.el('input');name.readOnly=true;name.placeholder='未选择文件';nameField.append(name);
 const typeField=runtime.el('label','mac-file-field','文件类型'),type=runtime.el('span','mac-file-type','—');typeField.append(type);
 const actions=runtime.el('div','mac-file-actions'),cancel=runtime.btn('取消',closeMacFilePicker,'outline'),open=runtime.btn('打开',()=>void openMacSelection(),'primary');open.disabled=true;actions.append(cancel,open);runtime.append(footer,nameField,typeField,actions);
 runtime.append(window,titlebar,toolbar,body,footer,input);body.append(side,main);dialog.append(window);
 const recent=[];for(const owner of runtime.liveItems())for(const attachment of (owner.attachments||[]).filter(a=>a.kind!=='link'))recent.push({attachment,itemId:owner.id,itemTitle:owner.title});
 recent.sort((a,b)=>String(b.attachment.createdAt||'').localeCompare(String(a.attachment.createdAt||'')));
 const selectedRow=()=>recent.find(row=>row.attachment.id===macSelectedAttachment);
 const selectedSummary=()=>{
  for(const tr of tbody.querySelectorAll('[data-attachment-id]')){
   const current=tr.dataset.attachmentId===macSelectedAttachment;tr.classList.toggle('selected',current);tr.setAttribute('aria-selected',String(current));
  }
  const shown=macFileChosen||selectedRow()?.attachment;
  name.value=shown?.name||'';type.textContent=shown?fileTypeLabel(shown):'—';open.disabled=!shown;
 };
 const openAttachment=()=>{if(!active())return;const row=selectedRow();if(!row)return;const attachment=runtime.liveItems().find(item=>item.id===row.itemId)?.attachments?.find(file=>file.id===row.attachment.id);if(!attachment){runtime.notify('附件已移除，请重新选择',true);return}closeMacFilePicker();void runtime.previewAttachment(attachment)};
 const openMacSelection=()=>{if(!active())return;if(macFileChosen)void submitMacFile();else openAttachment()};
 const paintPicker=()=>{
  if(!active())return;const query=search.value.trim().toLowerCase(),rows=recent.filter(row=>!query||String(row.attachment.name||'').toLowerCase().includes(query)||String(row.itemTitle||'').toLowerCase().includes(query));
  tbody.replaceChildren();
  if(macFileChosen){const row=runtime.el('tr','mac-file-row selected');row.tabIndex=0;const cell=runtime.el('td'),label=runtime.el('span','mac-file-name'),icon=runtime.el('span','mac-file-icon');icon.innerHTML=runtime.svg('<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>');runtime.append(label,icon,runtime.el('span','',macFileChosen.name));cell.append(label);row.append(cell,runtime.el('td','',fileTypeLabel(macFileChosen)),runtime.el('td','','待上传'));row.onclick=()=>{if(!active())return;macSelectedAttachment=null;paintPicker()};row.ondblclick=()=>{if(active())void submitMacFile()};tbody.append(row)}
  for(const row of rows){const tr=runtime.el('tr','mac-file-row'+(row.attachment.id===macSelectedAttachment?' selected':''));tr.tabIndex=0;tr.dataset.attachmentId=row.attachment.id;const cell=runtime.el('td'),label=runtime.el('span','mac-file-name'),icon=runtime.el('span','mac-file-icon');icon.innerHTML=runtime.svg('<path d="M6 3h8l4 4v14H6zM14 3v5h4"/>');runtime.append(label,icon,runtime.hitEl('span','',row.attachment.name||'附件',runtime.oneSearchPhrase(query)));cell.append(label);const hit=runtime.searchHitSnippet(runtime.hiddenSearchTerms(runtime.oneSearchPhrase(query),row.attachment.name),row.itemTitle);if(hit)cell.append(runtime.hitEl('span','search-hit-context',hit,runtime.oneSearchPhrase(query)));tr.append(cell,runtime.el('td','',fileTypeLabel({name:row.attachment.name,mime:row.attachment.mime})),runtime.el('td','',fileDateLabel(row.attachment.createdAt)));tr.onclick=()=>{if(!active())return;const wasLocal=!!macFileChosen;macFileChosen=null;input.value='';macSelectedAttachment=row.attachment.id;if(wasLocal)paintPicker();else selectedSummary()};tr.ondblclick=()=>{if(!active())return;macSelectedAttachment=row.attachment.id;openAttachment()};tr.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();tr.ondblclick()}else if(e.key===' '){e.preventDefault();tr.click()}};tbody.append(tr)}
  selectedSummary();empty.hidden=Boolean(macFileChosen)||rows.length>0;
 };
 input.onchange=()=>{if(!active())return;macFileChosen=input.files&&input.files[0]||null;macSelectedAttachment=null;paintPicker()};
 search.oninput=paintPicker;
 main.ondragover=event=>{event.preventDefault();main.classList?.add?.('is-over')};main.ondragleave=()=>main.classList?.remove?.('is-over');
 main.ondrop=event=>{event.preventDefault();if(!active())return;main.classList?.remove?.('is-over');const file=event.dataTransfer?.files?.[0];if(file){macFileChosen=file;macSelectedAttachment=null;input.value='';paintPicker()}};
 dialog.onclose=()=>{if(macFileDialog===dialog)closeMacFilePicker()};
 document.body.append(dialog);document.body.classList?.add?.('mac-file-open');dialog.showModal();macFileDialog=dialog;paintPicker();search.focus?.();
}
return {closeMacFilePicker,fileTypeLabel,fileDateLabel,submitMacFile,openMacFilePicker};
}
