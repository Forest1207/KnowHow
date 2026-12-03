import {createTopJournalPanel} from './TopJournals.jsx';
// Explicit runtime ports keep this component independently testable.
export function createBulletinSourcesController(runtime){
let syncScope=null;
function topJournalCandidateMeta(item){return [item.journal,item.date,item.authors].filter(Boolean).join(' · ')}
function topJournalItem(candidate,fieldLabel,collection=runtime.route.collection){return {id:runtime.uid(),title:candidate.title||'未命名文献',authors:String(candidate.authors||''),date:String(candidate.date||''),type:'journal-article',doi:String(candidate.doi||''),url:String(candidate.url||''),abstract:String(candidate.abstract||''),journal:String(candidate.journal||''),note:'',tags:fieldLabel?[fieldLabel]:[],collectionIds:collection!=='all'&&collection!==runtime.TRASH?[collection]:[],links:[],attachments:[],versions:[],provenance:{source:'top-journal',retrievedAt:new Date().toISOString()},ai:{status:'not_connected'}}}
async function importTopJournalCandidate(candidate){
 if(runtime.workspace.busy||runtime.session.expired||!runtime.workspace.data)return false;
 const doi=String(candidate.doi||'').toLowerCase(),duplicate=runtime.workspace.data.items.find(item=>doi&&String(item.doi||'').toLowerCase()===doi);
 if(duplicate){runtime.notify('该文献已在资料库中');return false}
 const fieldLabel=runtime.topJournalFields[runtime.topJournalField]||runtime.topJournalField,item=topJournalItem(candidate,fieldLabel);
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch,view=runtime.route.view,selected=runtime.route.selected;
 const current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 try{
  const next=runtime.clone(runtime.workspace.data);next.items.unshift(item);
  if(!await runtime.mutate(next,'已加入资料库')||!current())return false;
  runtime.queueImportedOriginals([candidate]);
  if(runtime.route.view===view&&runtime.route.selected===selected){runtime.route.selected=item.id;runtime.selectedAttachment=null;runtime.render()}
  return true;
 }catch(error){if(current())runtime.notify(error.message,true);return false}
}
async function syncAutoBulletin({force=false}={}){
 if(syncScope&&(syncScope.owner!==runtime.session.user?.id||syncScope.epoch!==runtime.session.epoch))runtime.autoBulletinBusy=false;
 if(!runtime.workspace.data||runtime.workspace.busy||runtime.session.expired||runtime.autoBulletinBusy)return false;
 const config=runtime.autoBulletinConfig();if(!config.enabled&&!force)return false;
 const today=new Date().toISOString().slice(0,10);if(!force&&config.lastRun===today)return false;
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch,snapshot=runtime.clone(config),collection=runtime.route.collection,sources=runtime.clone(runtime.workspace.data.wechatTracking?.sources||config.feeds);
 const current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 const request={owner,epoch};syncScope=request;runtime.autoBulletinBusy=true;let added=0;
 try{
  const label=runtime.topJournalFields[snapshot.field]||snapshot.field;
  const result=await runtime.api('/api/top-journals/latest',{method:'POST',body:JSON.stringify({field:snapshot.field,days:snapshot.days,rows:5})});
  if(!current())return false;
  const next=runtime.clone(runtime.workspace.data),seen=new Set(next.items.map(item=>String(item.doi||'').toLowerCase()).filter(Boolean));let topAdded=0;
  for(const candidate of (result.items||[]).slice(0,30)){const doi=String(candidate.doi||'').toLowerCase();if(!doi||seen.has(doi))continue;next.items.unshift(topJournalItem(candidate,label,collection));seen.add(doi);topAdded++}
  if(topAdded){const saved=await runtime.mutate(next,`前沿简报自动更新 ${topAdded} 条`);if(!current()||!saved)return false;added+=topAdded;runtime.queueImportedOriginals(next.items.slice(0,topAdded))}
  for(const source of sources){
   if(!force&&source.lastAttempt?.slice(0,10)===today)continue;
   const response=await runtime.api('/api/wechat/sync',{method:'POST',body:JSON.stringify({url:source.url})});
   if(!current())return false;
   if(runtime.workspaceResponseCanAdvance(response)){runtime.workspace.data=response.state;runtime.workspace.revision=response.revision}
  }
  if(added)runtime.render();
  if(config.field===snapshot.field&&config.days===snapshot.days){config.lastRun=today;runtime.saveAutoBulletin();}runtime.notify(added?`前沿简报自动更新 ${added} 条`:'前沿简报已是最新');return true;
 }catch(error){if(current()&&!force)runtime.notify('前沿简报自动更新失败：'+error.message,true);return false}finally{if(syncScope===request&&current())runtime.autoBulletinBusy=false}
}
const {topJournalPanel}=createTopJournalPanel(runtime,{meta:topJournalCandidateMeta,import:importTopJournalCandidate});
return {topJournalCandidateMeta,topJournalItem,importTopJournalCandidate,syncAutoBulletin,topJournalPanel};
}
