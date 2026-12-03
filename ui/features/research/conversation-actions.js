/** Conversation mutations apply only to the conversation/session that initiated them. */
export function createConversationActions(host,{aiResearchSearch}){
 let branchSequence=0;
 function scope(){return {id:host.researchConversation?.id,epoch:host.researchEpoch,sessionEpoch:host.session.epoch,owner:host.session.user?.id}}
 function current(context){return !host.session.expired&&context.id===host.researchConversation?.id&&context.epoch===host.researchEpoch&&context.sessionEpoch===host.session.epoch&&context.owner===host.session.user?.id}
 async function researchSelectBranch(leafId){
  if(host.researchPending||host.session.expired||!host.session.user?.id||!host.researchConversation)return false;
  const context=scope(),sequence=++branchSequence,revision=host.researchConversation.revision;
  try{
   const result=await host.api('/api/research/conversations/'+context.id+'/branch',{method:'POST',body:JSON.stringify({leafId,revision})});
   if(!current(context)||sequence!==branchSequence)return false;
   if(result?.conversation?.id!==context.id)throw Error('分支响应不属于当前对话，请刷新后重试');
   host.researchConversation=result.conversation;host.researchSetSession(result.session);host.researchRefresh();return true;
  }catch(error){if(!current(context)||sequence!==branchSequence)return false;throw error}
 }
 async function researchReviseTurn(turn,edit){
  if(host.researchPending||host.session.expired||!host.researchConversation)return;
  const context=scope(),text=edit?await host.promptDialog({title:'编辑问题',value:turn.question,confirmLabel:'重新生成'}):turn.question;
  if(!text?.trim()||!current(context))return;
  try{
   const parent=host.researchConversation.branches?.find(branch=>branch.id===turn.id)?.parentId||null;
   if(!await researchSelectBranch(parent)||!current(context))return;
   host.researchQuestion=text;host.researchRetry=null;host.researchRefresh();await aiResearchSearch();
  }catch(error){if(current(context))host.notify(error.message,true)}
 }
 return {researchSelectBranch,researchReviseTurn};
}
