import {mountCandidates} from './Candidates.jsx';
export function createResearchCandidates(host,ports){
function researchDuplicate(c){const doi=host.doiKey(c.doi||c.provenance?.identifiers?.doi),pmid=String(c.pmid||c.provenance?.identifiers?.pmid||'');return host.workspace.data.items.some(item=>Boolean(doi&&host.doiKey(item.doi||item.provenance?.identifiers?.doi)===doi||pmid&&String(item.pmid||item.provenance?.identifiers?.pmid||'')===pmid))}
function researchChosen(){return (host.researchSession?.candidates||[]).filter(c=>host.researchSelection.has(c.id)&&!researchDuplicate(c))}
function researchImportReady(){return !host.researchPending&&!host.researchLoading&&!host.workspace.busy&&host.researchConsent&&researchChosen().length>0&&researchChosen().every(c=>['article','review'].includes(host.researchTypes[c.id]))}
function renderResearchResults(parent){
 const panel=host.el('section','panel research-results');panel.id='researchResults';
 mountCandidates(panel,host,ports,{duplicate:researchDuplicate,chosen:researchChosen,ready:researchImportReady,importSelection:importResearchSelection});parent.append(panel);
}
async function importResearchSelection(){
 if(!researchImportReady()||host.session.expired)return;
 const session=host.researchSession,chosen=researchChosen(),previewRevision=host.workspace.revision,epoch=host.researchEpoch,owner=host.session.user?.id,sessionEpoch=host.session.epoch;let committed=false;
 const sameSession=()=>!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===sessionEpoch;
 const current=()=>sameSession()&&epoch===host.researchEpoch&&host.researchSession?.id===session.id;
 host.researchPending=true;host.researchStage='importing';host.researchConsent=false;host.lock(true);host.researchRefresh();
 try{
  const result=await host.api('/api/research/import',{method:'POST',body:JSON.stringify({sessionId:session.id,candidateIds:chosen.map(c=>c.id),revision:previewRevision,confirmed:true,typeConfirmations:Object.fromEntries(chosen.map(c=>[c.id,host.researchTypes[c.id]])),...(host.researchTopic?{topicId:host.researchTopic,relation:host.researchRelation}:{}),...(host.researchCollection?{collectionId:host.researchCollection}:{})})});
  if(!current())return;committed=true;
  if(!result.state||result.revision===undefined)throw Error('入库响应不完整');
  const verified=await host.api('/api/state',{cache:'no-store'});
  if(!current())return;
  if(verified.revision<host.workspace.revision||verified.revision!==result.revision||JSON.stringify(verified.state)!==JSON.stringify(result.state))throw Error('云端读回与入库结果不一致');
  host.workspace.data=verified.state;host.workspace.revision=verified.revision;host.queueImportedOriginals(chosen);host.researchSelection.clear();host.researchTypes={};
  host.notify(`已入库 ${result.result?.added||0} 条${result.result?.skipped?'，跳过 '+result.result.skipped+' 条重复文献':''}`);
 }catch(error){if(current()){host.researchError=(committed?'入库已提交，但尚未验证：':'')+error.message+' 请刷新资料库后重新核对并确认。';host.researchSelection.clear();host.researchTypes={}}}
 finally{if(sameSession())host.lock(false);if(current()){host.researchPending=false;host.researchStage='';host.render()}}
}
return {researchDuplicate,researchChosen,researchImportReady,renderResearchResults,importResearchSelection};
}
