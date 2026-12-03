import {renderProjectEditorStatus,disposeProjectEditorStatus} from './EditorStatus.jsx';
// Project receipts preserve exactly the same operation across uncertain retries.
export function createProjectEditorController(runtime){
 let activeDispose=null;
 function projectEditor(titleText,projectId,key,makeOperation,fill){
  activeDispose?.();
  const owner=runtime.session.user.id,epoch=runtime.session.epoch,storageKey='knowhow-project-draft:'+owner+':'+key;
  let expectedRevision=runtime.workspace.revision,receipt=null,saving=false,disposed=false;
  const status={error:'',canReload:false,comparison:undefined},baseline=new Map();
  const sessionCurrent=()=>owner===runtime.session.user?.id&&epoch===runtime.session.epoch&&!runtime.session.expired;
  const current=()=>!disposed&&sessionCurrent()&&runtime.editing===submit&&runtime.$('#editor').open;
  const draftValues=()=>[...fields.querySelectorAll('[name]')].map(input=>[input.name,input.value]);
  const stash=()=>{if(!current()||saving)return;try{sessionStorage.setItem(storageKey,JSON.stringify({revision:expectedRevision,receipt,values:draftValues()}))}catch{}};
  const adopt=result=>{if(!result?.state||!Number.isSafeInteger(result.revision)||!runtime.workspaceResponseCanAdvance(result))throw Error('保存结果未确认');runtime.workspace.data=result.state;runtime.workspace.revision=result.revision;runtime.libraryUndoStack=[];runtime.libraryRedoStack=[]};
  const captureDisabled=()=>{for(const input of fields.querySelectorAll('input,textarea,select,button'))if(!statusRoot.contains(input))baseline.set(input,input.disabled)};
  function paint(){if(!disposed)renderProjectEditorStatus(statusRoot,{...status,saving,canRetry:Boolean(receipt),onReload:()=>void reload(),onRetry:()=>{if(receipt)void send(receipt)},onDiscard:()=>void discard()})}
  function freeze(value){
   for(const input of fields.querySelectorAll('input,textarea,select,button'))if(!statusRoot.contains(input))input.disabled=Boolean(value||baseline.get(input)||(receipt&&input.matches('input,textarea,select')));
   runtime.$('#saveEditor').disabled=value;paint();
  }
  const finish=()=>{
   const visible=current();try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}
   if(visible){runtime.$('#editor').close();if(projectId)runtime.projectPage=projectId;runtime.render()}runtime.notify('项目已保存');
  };
  async function send(payload){
   if(!current()||saving||runtime.workspace.busy)return;
   if(runtime.canvasGeometryStatus().pending){status.error='请先完成画布位置保存，再保存项目';paint();return}
   saving=true;status.error='';freeze(true);runtime.lock(true);
   try{const result=await runtime.api('/api/projects/'+encodeURIComponent(projectId),{method:'PATCH',body:JSON.stringify(payload)});if(!sessionCurrent())return;adopt(result);finish()}
   catch(error){if(current()){if([400,404,410,413].includes(error.status))receipt=null;status.error=error.message;status.canReload=true;paint()}else if(sessionCurrent())runtime.notify(error.message,true)}
   finally{if(sessionCurrent())runtime.lock(false);saving=false;if(current()){freeze(false);stash()}}
  }
  async function submit(form){
   if(!current()||saving)return;
   if(receipt){await send(receipt);return}
   captureDisabled();const operation=makeOperation(form);
   receipt={fingerprint:JSON.stringify(operation),requestId:crypto.randomUUID(),revision:expectedRevision,operation};stash();await send(receipt);
  }
  async function reload(){
   if(!current()||saving||runtime.workspace.busy)return;
   if(!receipt)captureDisabled();saving=true;freeze(true);runtime.lock(true);
   try{
    const result=await runtime.api('/api/state',{cache:'no-store'});if(!current())return;adopt(result);
    const project=runtime.workspace.data.topics.find(topic=>topic.id===projectId)?.project;
    if(receipt&&project?.receipts?.some(entry=>entry.id===receipt.requestId)){finish();return}
    expectedRevision=runtime.workspace.revision;receipt=null;
    status.error='已载入最新项目。请对照下方云端内容核对草稿，再明确保存。';status.comparison=project?{questions:project.questions,records:project.records}:null;paint();
   }catch(error){if(current()){status.error=error.message;paint()}}
   finally{if(sessionCurrent())runtime.lock(false);saving=false;if(current()){freeze(false);stash()}}
  }
  async function discard(){
   if(!current()||saving)return;const before=JSON.stringify(draftValues());
   const accepted=await runtime.promptDialog({title:'放弃此草稿',message:'放弃此表单的未保存内容？',confirmLabel:'放弃',destructive:true});
   if(!accepted||!current()||saving||JSON.stringify(draftValues())!==before)return;
   try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}
   runtime.$('#editor').close();
  }
  runtime.openEditor(titleText,submit);fill();
  const fields=runtime.$('#fields'),dialog=runtime.$('#editor'),statusRoot=runtime.el('div','wide project-editor-status');fields.append(statusRoot);
  try{
   const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');
   if(saved&&Array.isArray(saved.values)){
    expectedRevision=saved.revision;receipt=saved.receipt;
    for(const [name,value] of saved.values){const input=[...fields.querySelectorAll('[name]')].find(input=>input.name===name);if(input){input.value=value;input.dispatchEvent(new Event('change'))}}
    status.error='已恢复本页草稿；保存时将核对云端版本。';status.canReload=true;
   }
  }catch{}
  captureDisabled();freeze(false);fields.oninput=fields.onchange=stash;
  const observer=new MutationObserver(()=>{if(!statusRoot.isConnected)dispose()});observer.observe(fields,{childList:true});
  const closed=()=>{if(!dialog.open)dispose()};dialog.addEventListener('close',closed);
  function dispose(){if(disposed)return;disposed=true;observer.disconnect();dialog.removeEventListener('close',closed);if(fields.oninput===stash)fields.oninput=null;if(fields.onchange===stash)fields.onchange=null;disposeProjectEditorStatus(statusRoot);statusRoot.remove();if(activeDispose===dispose)activeDispose=null}
  activeDispose=dispose;
 }
 return {projectEditor};
}
