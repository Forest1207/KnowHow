import {btn,uid} from '../../core/dom.js';

// The reader and research view can save before the lazy note editor has loaded.
export function noteRecordSame(a,b){
 return Boolean(a&&b)&&['id','body','createdAt','updatedAt'].every(key=>a[key]===b[key]);
}

export function createNoteSaveActions({session,workspace,api,workspaceResponseCanAdvance,renderNoteList,notify,openReaderNote}){
 function saveAction(body,id,openSaved){
  const owner=session.user?.id,epoch=session.epoch,now=new Date().toISOString();
  const note={id,body,createdAt:now,updatedAt:now};
  const exists=()=>workspace.data?.notes?.some(entry=>entry.id===id);
  const current=()=>!session.expired&&session.epoch===epoch&&session.user?.id===owner;
  let saved=Boolean(exists());
  const action=btn('保存为笔记',async()=>{
   if(action.disabled||!current())return;
   action.disabled=true;
   try{
    if(saved){
     await openSaved?.(id);
     return;
    }
    const baseRevision=workspace.revision;
    const result=await api('/api/notes',{method:'PATCH',body:JSON.stringify({base:null,note,revision:baseRevision})});
    if(!current())return;
    if(result.state&&workspaceResponseCanAdvance(result)){
     workspace.data=result.state;
     workspace.revision=result.revision;
    }else if(workspace.revision===baseRevision&&result.revision===baseRevision+1&&noteRecordSame(result.note,note)){
     workspace.data={...workspace.data,notes:[note,...(workspace.data.notes||[]).filter(n=>n.id!==id)]};
     workspace.revision=result.revision;
    }
    if(!exists())throw Error('请刷新核对笔记');
    saved=true;
    renderNoteList();
   }catch(error){if(current())notify(error.message,true)}
   finally{if(current())paint()}
  },'text-btn');
  function paint(){
   action.disabled=saved&&!openSaved;
   if(!saved)return;
   action.textContent=openSaved?'打开笔记':'已保存为笔记';
   if(openSaved)action.dataset.noteSaved='true';
  }
  paint();
  return action;
 }
 return {
  researchNoteAction:(body,id=uid())=>saveAction(body,id),
  readerNoteAction:body=>saveAction(body,uid(),openReaderNote)
 };
}
