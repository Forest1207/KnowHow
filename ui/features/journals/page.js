import {createJournalsComponents} from './Journals.jsx';
// Explicit runtime ports keep this component independently testable.
export function createJournalsPage(runtime){
function searchActionLabel(sub){return sub.lastResult?.status==='error'?'重试':sub.searchProgress&&!sub.searchProgress.complete?'继续检索':'手动增量检索'}
const components=createJournalsComponents(runtime,{edit:subscriptionEditor,search:runSearch,label:searchActionLabel});
function legacySubscriptions(p){components.render(p)}
function subscriptionEditor(s=null){if(!runtime.workspace.data||runtime.workspace.busy||runtime.session.expired||runtime.route.view!=='journals')return;if(s){s=runtime.workspace.data.subscriptions.find(item=>item.id===s.id);if(!s)return;}const owner=runtime.session.user?.id,epoch=runtime.session.epoch;const current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&runtime.editing===submit&&runtime.route.view==='journals'&&runtime.$('#editor')?.open;const submit=async f=>{if(!current())return;const n=runtime.clone(runtime.workspace.data);const latest=s?runtime.workspace.data.subscriptions.find(item=>item.id===s.id):null;const v={...(latest||{}),id:s?.id||runtime.uid(),name:f.get('name').trim(),query:f.get('query').trim(),journalIssn:f.get('journalIssn').trim(),fromDate:f.get('fromDate'),untilDate:f.get('untilDate'),typePolicy:f.get('typePolicy'),cadence:f.get('cadence'),enabled:false,lastRun:latest?.lastRun||null};if(!v.name||(!v.query&&!v.journalIssn))throw Error('请填写名称，以及关键词或期刊 ISSN');if(v.untilDate&&v.fromDate>v.untilDate)throw Error('结束日期不能早于起始日期');if(s){const index=n.subscriptions.findIndex(x=>x.id===s.id);if(index<0)throw Error('检索配置已移除，请刷新');n.subscriptions[index]=v}else n.subscriptions.push(v);if(await runtime.mutate(n)&&current()){runtime.selectDiscoverySource(v.id);runtime.$('#editor').close();runtime.render()}};runtime.openEditor(s?'编辑检索':'新建检索',submit);components.fields(s,current)}
async function runSearch(id){
 if(runtime.workspace.busy||!runtime.workspace.data||runtime.session.expired)return;const sub=runtime.workspace.data.subscriptions.find(item=>item.id===id);if(!sub)return;
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch,current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 const retryAt=sub.searchProgress?.retryAt;if(retryAt&&Date.parse(retryAt)>Date.now()){runtime.notify('请在 '+runtime.formatAITime(retryAt)+' 后重试',true);return}
 runtime.selectDiscoverySource(id);if(runtime.discoveryData&&runtime.$('#discoveryPanel'))runtime.renderDiscovery();runtime.lock(true);
 try{
  const d=await runtime.api('/api/search',{method:'POST',body:JSON.stringify({subscriptionId:id})});if(!current())return;
  if(!d.state||!Number.isSafeInteger(d.revision)||!d.result)throw Error('检索响应不完整，请刷新核实');
  if(runtime.workspaceResponseCanAdvance(d)){runtime.workspace.data=d.state;runtime.workspace.revision=d.revision}
  runtime.render();const result=d.result,status=result.status==='error'?'检索暂未完成':result.continuation||result.complete===false||result.truncated?'本批候选已保存，可继续检索':'检索完成';runtime.notify(`${status}：待审核新增 ${result.added||0} 条，更新 ${result.updated||0} 条${result.error?.message?'。'+result.error.message:''}`,result.status==='error');
 }catch(e){
  if(!current())return;
  try{const latest=await runtime.api('/api/state');if(current()&&latest.state&&Number.isSafeInteger(latest.revision)&&runtime.workspaceResponseCanAdvance(latest)){runtime.workspace.data=latest.state;runtime.workspace.revision=latest.revision;runtime.render()}}catch{}
  if(current())runtime.notify(e.message,true);
 }finally{if(current())runtime.lock(false)}
}
return {searchActionLabel,legacySubscriptions,subscriptionEditor,runSearch,dispose:components.dispose};
}
