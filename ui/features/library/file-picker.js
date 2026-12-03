import {createFilePickerView} from './FilePicker.jsx';
// Explicit runtime ports keep this component independently testable.
export function createFilePicker(runtime){
let macFileDialog=null,macFileItem=null,macFileChosen=null,macFileSubmit=null,macFileOwner=null,macSelectedAttachment=null;
let pickerEpoch=null,pickerView=null,refreshPicker=null;const submitting=new WeakSet();
function closeMacFilePicker(){const dialog=macFileDialog;pickerView?.dispose();pickerView=null;refreshPicker=null;macFileDialog=null;macFileItem=null;macFileChosen=null;macFileSubmit=null;macFileOwner=null;macSelectedAttachment=null;try{dialog?.close()}catch{}dialog?.remove?.();document.body.classList?.remove?.('mac-file-open')}
function fileTypeLabel(file){const name=String(file?.name||''),type=String(file?.type||file?.mime||'');if(/\.pdf$/i.test(name)||type==='application/pdf')return 'PDF 文档';if(/\.(png|jpe?g)$/i.test(name)||type.startsWith('image/'))return '图片';if(/\.md$/i.test(name))return 'Markdown';if(/\.txt$/i.test(name)||type.startsWith('text/'))return '文本';const ext=name.split('.').pop();return ext&&ext!==name?ext.toUpperCase()+' 文件':'未知类型'}
function fileDateLabel(value){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})}
async function submitMacFile(){
 const file=macFileChosen,item=macFileItem,submit=macFileSubmit,dialog=macFileDialog,owner=macFileOwner,epoch=pickerEpoch,paint=refreshPicker;
 const sameSession=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 const active=()=>macFileDialog===dialog&&dialog?.isConnected&&dialog.open&&macFileChosen===file&&sameSession();
 if(!file||!item||runtime.workspace.busy||!active()||submitting.has(dialog))return false;
 submitting.add(dialog);dialog.setAttribute('aria-busy','true');paint?.();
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
 finally{submitting.delete(dialog);if(dialog.isConnected)dialog.setAttribute('aria-busy','false');if(active())paint?.()}
}
function openMacFilePicker(item,{onSubmit=null}={}){
 if(!item||runtime.workspace.busy||runtime.session.expired||!runtime.workspace.data)return;closeMacFilePicker();macFileItem=item;macFileSubmit=onSubmit;macFileOwner=runtime.session.user?.id;pickerEpoch=runtime.session.epoch;const owner=macFileOwner,epoch=pickerEpoch;
 const dialog=runtime.el('dialog','mac-file-dialog'),active=()=>macFileDialog===dialog&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;dialog.id='macFileDialog';dialog.setAttribute('aria-label','最近使用');
 const recent=[];for(const owner of runtime.liveItems())for(const attachment of (owner.attachments||[]).filter(a=>a.kind!=='link'))recent.push({attachment,itemId:owner.id,itemTitle:owner.title});
 recent.sort((a,b)=>String(b.attachment.createdAt||'').localeCompare(String(a.attachment.createdAt||'')));
 const current=()=>active()&&dialog.isConnected&&dialog.open;
 const openAttachment=id=>{if(!current())return;const row=recent.find(row=>row.attachment.id===(id||macSelectedAttachment));if(!row)return;const attachment=runtime.liveItems().find(item=>item.id===row.itemId)?.attachments?.find(file=>file.id===row.attachment.id);if(!attachment){runtime.notify('附件已移除，请重新选择',true);return}closeMacFilePicker();void runtime.previewAttachment(attachment)};
 const actions={
  close:()=>{if(current())closeMacFilePicker()},
  choose:file=>{if(!current())return;macFileChosen=file;macSelectedAttachment=null;paint()},
  select:id=>{if(!current())return;macFileChosen=null;macSelectedAttachment=id;paint()},
  open:id=>{if(!current())return;if(id)openAttachment(id);else if(macFileChosen)void submitMacFile();else openAttachment()}
 };
 const view=createFilePickerView(dialog,current);
 function paint(){if(current())view.paint({item,recent,file:macFileChosen,selected:macSelectedAttachment,busy:submitting.has(dialog),typeLabel:fileTypeLabel,dateLabel:fileDateLabel,actions})}
 dialog.onclose=()=>{if(macFileDialog===dialog&&!dialog.open)closeMacFilePicker()};
 document.body.append(dialog);document.body.classList?.add?.('mac-file-open');dialog.showModal();macFileDialog=dialog;pickerView=view;refreshPicker=paint;paint();dialog.querySelector('input[type=search]')?.focus();
}

return {closeMacFilePicker,fileTypeLabel,fileDateLabel,submitMacFile,openMacFilePicker};
}
