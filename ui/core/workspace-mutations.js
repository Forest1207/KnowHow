/** Workspace writes and history share one session/revision contract. */
export function createWorkspaceMutations(host){
 const scope=()=>({owner:host.session.user?.id,epoch:host.session.epoch});
 const current=token=>!host.session.expired&&host.session.user?.id===token.owner&&host.session.epoch===token.epoch;
 function mergeGeometry(before,after,next){
  const model=host.canvasGeometryModel,changes=model.geometryDiff(before,after);
  if(!changes.length||!host.canvasImportSame(model.applyGeometry(before,changes).state,after))throw Error('云端资料已变化，请重新确认本次操作。');
  const permitted=changes.filter(edit=>(next[edit.table]||[]).some(row=>row.id===edit.id&&(row.parentId||'')===edit.parentId));
  const applicable=permitted.map(edit=>{
   const target=next[edit.table].find(row=>row.id===edit.id),before={},after={};
   for(const [key,value] of Object.entries(edit.after))if((target[key]??null)===edit.before[key]){before[key]=edit.before[key];after[key]=value}
   return {...edit,before,after};
  }).filter(edit=>Object.keys(edit.after).length);
  return applicable.length?model.applyGeometry(next,applicable).state:next;
 }
 async function mutate(next,message='已保存到云端',{restoreCanvasGroupIndexes=[],renderResult=true}={}){
  const {workspace,session}=host;if(workspace.busy||session.expired||!workspace.data)return false;
  if(!host.libraryUndoBusy)next=host.canvasCleanupTopicChanges(workspace.data,next);
  if(host.canvasShapeModel&&!host.canvasShapesSupported()){
   try{host.canvasShapeModel.assertCanvasShapesWrite(workspace.data,next)}catch{host.notify('当前服务尚未启用图形操作，请刷新后重试；本次改动未保存。',true);return false}
  }
  const token=scope(),navigation=host.libraryNavigationKey(),beforeWait=workspace.data,revisionBeforeWait=workspace.revision;
  host.lock(true);
  try{
   if(host.canvasGeometryFlight){
    try{
     await host.canvasGeometryFlight;if(!current(token))return false;
     if(workspace.revision!==revisionBeforeWait)next=mergeGeometry(beforeWait,workspace.data,next);
    }catch(error){if(current(token))host.notify(error.message||'画布位置尚未同步，请确认后再保存。',true);return false}
   }
   if(!current(token))return false;
   if(host.canvasGeometryCurrent()&&host.canvasGeometryError){host.notify('请先处理画布位置保存问题，再保存其他修改。',true);return false}
   const previous=host.libraryUndoStack.at(-1);
   if(!host.libraryUndoBusy&&previous&&(previous.afterRevision!==workspace.revision||previous.owner!==token.owner||previous.epoch!==token.epoch))host.libraryUndoStack=[];
   const snapshot=host.libraryUndoBusy?null:{state:host.clone(workspace.data),revision:workspace.revision,...token};
   try{
    const response=await host.api('/api/state',{method:'PUT',body:JSON.stringify({state:next,revision:workspace.revision,...(restoreCanvasGroupIndexes.length?{restoreCanvasGroupIndexes}:{})})});
    if(!current(token))return false;
    const verified=await host.verifyLibraryMutation(response,token.owner);
    if(!current(token))return false;
    if(verified.revision<workspace.revision)throw Error('已收到更新的资料版本，请刷新后查看');
    workspace.data=verified.state;workspace.revision=verified.revision;
    if(snapshot){snapshot.afterRevision=workspace.revision;host.libraryUndoStack.push(snapshot);if(host.libraryUndoStack.length>30)host.libraryUndoStack.shift();host.libraryRedoStack=[]}
    if(renderResult&&navigation===host.libraryNavigationKey())host.render();host.notify(message);return true;
   }catch(error){if(current(token)){host.libraryUndoStack=[];host.notify(error.status===409?error.message:'保存结果尚未核实，请刷新资料库后查看。',true)}return false}
  }finally{if(current(token)){host.lock(false);host.canvasRuntime?.refreshHistory?.()}}
 }
 async function history(redo){
  const {workspace,session}=host,from=redo?'libraryRedoStack':'libraryUndoStack',to=redo?'libraryUndoStack':'libraryRedoStack';
  if(workspace.busy||session.expired||host.canvasGeometryStatus().pending||!host[from].length)return false;
  const snapshot=host[from].at(-1),token=scope();
  if(snapshot.afterRevision!==workspace.revision||snapshot.owner!==token.owner||snapshot.epoch!==token.epoch){host[from]=[];host.canvasRuntime?.refreshHistory?.();host.notify('资料或账号已变化，'+(redo?'重做':'撤销')+'记录已清除',true);return false}
  const inverse={state:host.clone(workspace.data),revision:workspace.revision,...token};host[from].pop();host.libraryUndoBusy=true;
  try{
   const options=redo?{}:{restoreCanvasGroupIndexes:host.canvasHistoryRestoreGroupIndexes(workspace.data,snapshot.state)};
   const saved=await mutate(snapshot.state,redo?'已重做下一步':'已撤销上一步',options);
   if(!current(token))return false;
   if(saved){inverse.afterRevision=workspace.revision;host[to].push(inverse);if(host[to].length>30)host[to].shift();if(host[from].length)host[from].at(-1).afterRevision=workspace.revision}
   return saved;
  }finally{if(current(token)){host.libraryUndoBusy=false;host.canvasRuntime?.refreshHistory?.()}}
 }
 return {mutate,undoLibraryChange:()=>history(false),redoLibraryChange:()=>history(true)};
}
