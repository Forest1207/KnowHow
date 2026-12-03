import {createDiscoveryComponents} from './Discovery.jsx';
// Explicit runtime ports keep this component independently testable.
export function createDiscoveryView(runtime){
function selectDiscoverySource(id){runtime.discoverySource=id;runtime.discoverySelection.clear();runtime.discoveryQuery='';runtime.discoveryType='';runtime.discoveryJournal='';runtime.discoveryFrom='';runtime.discoveryUntil=''}
function discoveryDuplicate(candidate){return Boolean(candidate.doi&&runtime.workspace.data.items.some(item=>runtime.doiKey(item.doi)===runtime.doiKey(candidate.doi)))}
function candidateImportable(candidate){const policy=candidate.typePolicy;return !discoveryDuplicate(candidate)&&(policy!=='article_review'||(candidate.typeConfirmation?.source==='user'&&['article','review'].includes(candidate.typeConfirmation.type)))}
function discoveryHighlightTerms(candidate){const sub=runtime.workspace.data?.subscriptions.find(x=>x.id===candidate.subscriptionId);return runtime.discoveryQuery.trim()?runtime.oneSearchPhrase(runtime.discoveryQuery):runtime.evidenceSearchTerms(sub?.query)}
function discoveryMatches(candidate){return (!runtime.discoverySource||candidate.subscriptionId===runtime.discoverySource)&&(!runtime.discoveryType||candidate.type===runtime.discoveryType)&&(!runtime.discoveryJournal||candidate.journal===runtime.discoveryJournal)&&(!runtime.discoveryFrom||(candidate.date&&candidate.date>=runtime.discoveryFrom))&&(!runtime.discoveryUntil||(candidate.date&&candidate.date<=runtime.discoveryUntil))&&(!runtime.discoveryQuery||[candidate.title,candidate.authors,candidate.abstract,candidate.doi,candidate.journal].join(' ').toLowerCase().includes(runtime.discoveryQuery.toLowerCase()))}
const components=createDiscoveryComponents(runtime,{load:loadDiscovery,detail:openCandidateDetail,duplicate:discoveryDuplicate,importable:candidateImportable,terms:discoveryHighlightTerms,matches:discoveryMatches});
function mountDiscovery(parent){const panel=runtime.el('section','panel discovery-panel');panel.id='discoveryPanel';panel.setAttribute('aria-label','检索结果待审核');parent.append(panel);void loadDiscovery(panel)}
async function loadDiscovery(panel=runtime.$('#discoveryPanel')){
 if(!panel||runtime.session.expired)return;
 components.ensure(panel);if(!components.current(panel))return;
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch,request=++runtime.discoveryLoad;
 const current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&request===runtime.discoveryLoad&&panel===runtime.$('#discoveryPanel')&&components.current(panel);
 runtime.discoverySelection.clear();components.paint(panel,{loading:true,error:''});
 try{const data=await runtime.api('/api/discovery',{cache:'no-store'});if(!current())return;if(!Array.isArray(data.candidates)||!Number.isSafeInteger(data.revision))throw Error('待审核数据不完整，请重试');runtime.discoveryData=data;components.paint(panel,{ready:true,loading:false,error:''})}
 catch(error){if(current()){components.paint(panel,{loading:false,error:error.message||'读取失败'});runtime.notify(error.message,true)}}
}
function renderDiscovery(panel=runtime.$('#discoveryPanel')){if(panel&&runtime.discoveryData)components.paint(panel,{ready:true,loading:false,error:''})}
function openCandidateDetail(candidate){components.open(candidate)}
return {selectDiscoverySource,discoveryDuplicate,candidateImportable,discoveryHighlightTerms,discoveryMatches,mountDiscovery,loadDiscovery,renderDiscovery,openCandidateDetail,dispose:components.dispose};
}
