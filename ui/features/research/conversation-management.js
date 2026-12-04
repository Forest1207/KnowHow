/** Rename/delete requests belong to the conversation and login that opened the action. */
export function createConversationManagement(host){
 const flights=new Set();
 async function manage(kind,viewCurrent=()=>true){
  const conversation=host.researchConversation;
  if(!conversation||!viewCurrent()||host.session.expired||!host.session.user?.id||host.researchPending||host.researchLoading)return false;
  const owner=host.session.user.id,epoch=host.session.epoch,researchEpoch=host.researchEpoch,id=conversation.id;
  const key=JSON.stringify([owner,epoch,researchEpoch,id]);if(flights.has(key))return false;flights.add(key);
  const current=()=>!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.researchEpoch===researchEpoch&&host.researchConversation?.id===id&&(host.route.view==='subscriptions'||host.researchInlineOpen);
  try{
   const answer=await host.promptDialog(kind==='rename'?{title:'对话名称',value:conversation.title,confirmLabel:'保存'}:{title:'删除对话',message:'删除这段对话及其专属附件？已保存的项目证据会保留。',confirmLabel:'删除',destructive:true});
   if(!answer||!current()||!viewCurrent()||host.researchPending||host.researchLoading)return false;
   if(kind==='rename'){
    const title=String(answer).trim();if(!title)return false;
    const revision=host.researchConversation.revision;
    const result=await host.api('/api/research/conversations/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({title,revision})});
    if(!current()||host.researchConversation.revision!==revision)return false;
    if(result?.conversation?.id!==id||!Number.isSafeInteger(result.conversation.revision)||result.conversation.revision<=revision||typeof result.conversation.title!=='string')throw Error('对话响应不匹配，请刷新后重试');
    host.researchConversation=result.conversation;
    host.researchHistory=host.researchHistory.map(row=>row.id===id?{...row,title:result.conversation.title,updatedAt:result.conversation.updatedAt}:row);
    host.researchRefresh();return true;
   }
   await host.api('/api/research/conversations/'+encodeURIComponent(id),{method:'DELETE'});
   if(!current())return false;
   host.researchHistory=host.researchHistory.filter(row=>row.id!==id);host.newResearchConversation();host.researchRefresh();return true;
  }catch(error){if(current())host.notify(error.message,true);return false}
  finally{flights.delete(key)}
 }
 return {rename:current=>manage('rename',current),remove:current=>manage('delete',current)};
}
