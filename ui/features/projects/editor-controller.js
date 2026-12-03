// Explicit runtime ports keep this component independently testable.
export function createProjectEditorController(runtime){
function projectEditor(titleText,projectId,key,makeOperation,fill){
 const owner=runtime.session.user.id,epoch=runtime.session.epoch,storageKey='knowhow-project-draft:'+owner+':'+key;let expectedRevision=runtime.workspace.revision,receipt=null,saving=false,errorBox,reloadButton,retryButton;
 const sessionCurrent=()=>owner===runtime.session.user?.id&&epoch===runtime.session.epoch&&!runtime.session.expired;
 const current=()=>sessionCurrent()&&runtime.editing===submit&&runtime.$('#editor').open;
 const stash=()=>{if(!current()||saving)return;try{sessionStorage.setItem(storageKey,JSON.stringify({revision:expectedRevision,receipt,values:[...runtime.$('#fields').querySelectorAll('[name]')].map(i=>[i.name,i.value])}))}catch{}};
 const adopt=d=>{if(!d?.state||!Number.isSafeInteger(d.revision)||!runtime.workspaceResponseCanAdvance(d))throw Error('保存结果未确认');runtime.workspace.data=d.state;runtime.workspace.revision=d.revision;runtime.libraryUndoStack=[];runtime.libraryRedoStack=[]};
 const freeze=value=>{for(const i of runtime.$('#fields').querySelectorAll('input,textarea,select,button'))i.disabled=value;runtime.$('#saveEditor').disabled=value};
 const finish=()=>{const visible=current();try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}if(visible){runtime.$('#editor').close();if(projectId)runtime.projectPage=projectId;runtime.render()}runtime.notify('项目已保存')};
 async function send(payload){
  if(!current()||saving||runtime.workspace.busy)return; if(runtime.canvasGeometryStatus().pending){throw Error('请先完成画布位置保存，再保存项目')}
  saving=true;freeze(true);runtime.lock(true);errorBox.textContent='';
  try{const d=await runtime.api('/api/projects/'+encodeURIComponent(projectId),{method:'PATCH',body:JSON.stringify(payload)});if(!sessionCurrent())return;adopt(d);finish()}
  catch(error){if(current()){if([400,404,410,413].includes(error.status))receipt=null;errorBox.textContent=error.message;reloadButton.hidden=false;retryButton.hidden=!receipt;}else if(sessionCurrent())runtime.notify(error.message,true)}
  finally{if(sessionCurrent())runtime.lock(false);saving=false;if(current()){freeze(false);if(receipt)for(const i of runtime.$('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;stash()}}
 }
 async function submit(form){
  if(!current()||saving)return;if(receipt){await send(receipt);return}const operation=makeOperation(form),fingerprint=JSON.stringify(operation);
  if(receipt&&receipt.fingerprint!==fingerprint)throw Error('上次保存尚未核实，请先载入最新项目或重试原操作。草稿已保留。');
  if(!receipt)receipt={fingerprint,requestId:crypto.randomUUID(),revision:expectedRevision,operation};stash();await send(receipt);
 }
 runtime.openEditor(titleText,submit);fill();
 errorBox=runtime.el('p','wide project-form-error');errorBox.setAttribute('role','status');
 reloadButton=runtime.btn('载入最新项目，保留草稿',async()=>{
  if(!current()||saving||runtime.workspace.busy)return;saving=true;freeze(true);runtime.lock(true);
  try{const d=await runtime.api('/api/state',{cache:'no-store'});if(!current())return;adopt(d);const p=runtime.workspace.data.topics.find(t=>t.id===projectId)?.project;
   if(receipt&&p?.receipts?.some(r=>r.id===receipt.requestId)){finish();return}
   expectedRevision=runtime.workspace.revision;receipt=null;
   const live=p?{questions:p.questions,records:p.records}:null;
   errorBox.textContent='已载入最新项目。请对照下方云端内容核对草稿，再明确保存。';
   let comparison=runtime.$('#projectConflictComparison');if(!comparison){comparison=runtime.el('details','wide');comparison.id='projectConflictComparison';comparison.append(runtime.el('summary','','查看最新云端问题与记录'),runtime.el('pre'));runtime.$('#fields').append(comparison)}comparison.lastChild.textContent=JSON.stringify(live,null,2);
   retryButton.hidden=true;
  }catch(e){if(current())errorBox.textContent=e.message}finally{if(sessionCurrent())runtime.lock(false);saving=false;if(current()){freeze(false);if(receipt)for(const i of runtime.$('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;stash()}}
 },'outline');reloadButton.hidden=true;
 retryButton=runtime.btn('重试原操作',()=>{if(receipt)void send(receipt)},'outline');retryButton.hidden=true;
 const draftValues=()=>JSON.stringify([...runtime.$('#fields').querySelectorAll('[name]')].map(i=>[i.name,i.value]));
 const discard=runtime.btn('放弃此草稿',async()=>{
  if(!current()||saving)return;const before=draftValues();
  const accepted=await runtime.promptDialog({title:'放弃此草稿',message:'放弃此表单的未保存内容？',confirmLabel:'放弃',destructive:true});
  if(!accepted||!current()||saving||draftValues()!==before)return;
  try{sessionStorage.removeItem(storageKey);sessionStorage.removeItem('knowhow-project-id:'+owner+':'+key)}catch{}
  runtime.$('#editor').close();
 },'text-btn');
 runtime.$('#fields').append(errorBox,reloadButton,retryButton,discard);
 try{const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(saved&&Array.isArray(saved.values)){expectedRevision=saved.revision;receipt=saved.receipt;for(const [name,value]of saved.values){const i=[...runtime.$('#fields').querySelectorAll('[name]')].find(i=>i.name===name);if(i){i.value=value;i.dispatchEvent(new Event('change'))}}errorBox.textContent='已恢复本页草稿；保存时将核对云端版本。';reloadButton.hidden=false;retryButton.hidden=!receipt}}catch{}
 if(receipt)for(const i of runtime.$('#fields').querySelectorAll('input,textarea,select'))i.disabled=true;
 runtime.$('#fields').oninput=runtime.$('#fields').onchange=stash;
}
return {projectEditor};
}
