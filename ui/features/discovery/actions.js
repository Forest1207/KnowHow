export function createDiscoveryActions(runtime){
 const available=()=>!runtime.workspace.busy&&!runtime.session.expired&&Boolean(runtime.session.user&&runtime.discoveryData);
 const selected=()=>runtime.discoveryData.candidates.filter(c=>runtime.discoverySelection.has(c.id)&&runtime.discoveryMatches(c));
 function sessionGuard(){const owner=runtime.session.user?.id,epoch=runtime.session.epoch;return ()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch}
 function confirmationGuard(){const current=sessionGuard(),data=runtime.discoveryData,revision=data.revision,view=runtime.route.view;return ()=>current()&&available()&&runtime.discoveryData===data&&data.revision===revision&&runtime.route.view===view}
 async function execute(action,payload,message,onSaved){
  if(!available())return false;const current=sessionGuard();runtime.lock(true);
  try{
   const result=await runtime.api('/api/discovery/'+action,{method:'POST',body:JSON.stringify(payload)});
   if(!current())return false;
   if(!result.state||!Number.isSafeInteger(result.revision))throw Error('操作响应不完整，请刷新核实');
   if(runtime.workspaceResponseCanAdvance(result)){runtime.workspace.data=result.state;runtime.workspace.revision=result.revision}
   onSaved?.(result);runtime.discoverySelection.clear();runtime.render();runtime.notify(typeof message==='function'?message(result):message);return true;
  }catch(error){if(current()){runtime.notify(error.message,true);await runtime.loadDiscovery()}return false}
  finally{if(current())runtime.lock(false)}
 }
 async function confirmCandidateType(candidate,type){
  if(!available()||!['article','review'].includes(type)||!runtime.discoveryData.candidates.includes(candidate))return;const current=confirmationGuard(),dialog=runtime.candidateDetailDialog;
  const name=type==='review'?'综述':'研究论文',warning=['excluded','conflict'].includes(candidate.evidence?.status)?'索引记录存在排除或冲突信息。':'';
  const accepted=await runtime.promptDialog({title:'确认文献类型',message:`${warning}确认「${candidate.title}」属于${name}？`,confirmLabel:'确认'});
  if(!accepted||!current())return;
  return execute('confirm-type',{revision:runtime.discoveryData.revision,candidateIds:[candidate.id],type,confirmed:true},'已记录人工确认',()=>{if(runtime.candidateDetailDialog===dialog)dialog?.close()});
 }
 async function enrichDiscovery(){
  if(!available())return;const candidateIds=selected().map(c=>c.id);if(!candidateIds.length)return;
  if(candidateIds.length>5){runtime.notify('一次最多核实 5 条',true);return}
  return execute('enrich',{revision:runtime.discoveryData.revision,candidateIds},'核实记录已更新');
 }
 async function importDiscovery(){
  if(!available())return;const chosen=selected();if(!chosen.length)return;
  if(chosen.some(c=>!runtime.candidateImportable(c))){runtime.notify('请先依据原文确认所选文献类型',true);return}
  const candidateIds=chosen.map(c=>c.id);
  return execute('import',{revision:runtime.discoveryData.revision,candidateIds},result=>`已导入 ${result.result?.added??candidateIds.length} 条所选文献${result.result?.skipped?'，跳过 '+result.result.skipped+' 条重复记录':''}`,()=>runtime.queueImportedOriginals(chosen));
 }
 async function dismissDiscovery(){
  if(!available())return;const candidateIds=selected().map(c=>c.id);if(!candidateIds.length)return;const current=confirmationGuard(),selection=JSON.stringify(candidateIds);
  const accepted=await runtime.promptDialog({title:'移除候选文献',message:`确认从待审核中永久移除这 ${candidateIds.length} 条候选文献？`,confirmLabel:'移除',destructive:true});
  if(!accepted||!current()||JSON.stringify(selected().map(c=>c.id))!==selection)return;
  return execute('dismiss',{revision:runtime.discoveryData.revision,candidateIds},result=>`已移除 ${result.result?.dismissed??candidateIds.length} 条候选文献`);
 }
 return {confirmCandidateType,enrichDiscovery,importDiscovery,dismissDiscovery};
}
