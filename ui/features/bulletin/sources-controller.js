// Explicit runtime ports keep this component independently testable.
export function createBulletinSourcesController(runtime){
function topJournalCandidateMeta(item){return [item.journal,item.date,item.authors].filter(Boolean).join(' · ')}
function topJournalItem(candidate,fieldLabel,collection=runtime.route.collection){return {id:runtime.uid(),title:candidate.title||'未命名文献',authors:String(candidate.authors||''),date:String(candidate.date||''),type:'journal-article',doi:String(candidate.doi||''),url:String(candidate.url||''),abstract:String(candidate.abstract||''),journal:String(candidate.journal||''),note:'',tags:fieldLabel?[fieldLabel]:[],collectionIds:collection!=='all'&&collection!==runtime.TRASH?[collection]:[],links:[],attachments:[],versions:[],provenance:{source:'top-journal',retrievedAt:new Date().toISOString()},ai:{status:'not_connected'}}}
function importTopJournalCandidate(candidate){
 if(runtime.workspace.busy||runtime.session.expired||!runtime.workspace.data)return;
 const doi=String(candidate.doi||'').toLowerCase(),duplicate=runtime.workspace.data.items.find(item=>doi&&String(item.doi||'').toLowerCase()===doi);
 if(duplicate){runtime.route.selected=duplicate.id;runtime.selectedAttachment=null;runtime.render();runtime.notify('该文献已在资料库中');return}
 const fieldLabel=runtime.topJournalFields[runtime.topJournalField]||runtime.topJournalField,item=topJournalItem(candidate,fieldLabel);
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch;
 const next=runtime.clone(runtime.workspace.data);next.items.unshift(item);runtime.route.selected=item.id;runtime.selectedAttachment=null;void runtime.mutate(next,'已加入资料库').then(saved=>{if(saved&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch)runtime.queueImportedOriginals([candidate])});
}
async function syncAutoBulletin({force=false}={}){
 if(!runtime.workspace.data||runtime.workspace.busy||runtime.session.expired||runtime.autoBulletinBusy)return false;
 const config=runtime.autoBulletinConfig();if(!config.enabled&&!force)return false;
 const today=new Date().toISOString().slice(0,10);if(!force&&config.lastRun===today)return false;
 const owner=runtime.session.user?.id,epoch=runtime.session.epoch,snapshot=runtime.clone(config),collection=runtime.route.collection,sources=runtime.clone(runtime.workspace.data.wechatTracking?.sources||config.feeds);
 const current=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 runtime.autoBulletinBusy=true;let added=0;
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
 }catch(error){if(current()&&!force)runtime.notify('前沿简报自动更新失败：'+error.message,true);return false}finally{runtime.autoBulletinBusy=false}
}
function topJournalPanel(){
 const section=runtime.el('section','panel top-journal-panel');section.append(runtime.el('h2','','领域顶刊最新'));
 const toolbar=runtime.el('div','top-journal-toolbar'),field=runtime.el('select'),days=runtime.el('select'),refresh=runtime.btn('获取最新',()=>void loadTopJournals(),'primary');
 field.setAttribute('aria-label','领域');for(const [key,label] of Object.entries(runtime.topJournalFields))field.add(new Option(label,key));field.value=runtime.topJournalField;
 days.setAttribute('aria-label','时间范围');[7,30,90].forEach(value=>days.add(new Option(`最近 ${value} 天`,String(value))));days.value=String(runtime.topJournalDays);
 refresh.disabled=runtime.topJournalLoading;field.disabled=runtime.topJournalLoading;days.disabled=runtime.topJournalLoading;
 field.onchange=()=>{runtime.topJournalField=field.value;runtime.topJournalResult=null;runtime.topJournalError='';paint()};
 days.onchange=()=>{runtime.topJournalDays=Number(days.value);runtime.topJournalResult=null;runtime.topJournalError='';paint()};
 toolbar.append(field,days,refresh);section.append(toolbar);
 const status=runtime.el('p','hint top-journal-status'),list=runtime.el('div','top-journal-list');section.append(status,list);
 const paint=()=>{
  refresh.disabled=runtime.topJournalLoading;field.disabled=runtime.topJournalLoading;days.disabled=runtime.topJournalLoading;list.replaceChildren();
  if(runtime.topJournalLoading){status.textContent='正在获取领域顶刊最新文章…';return}
  if(runtime.topJournalError){status.textContent=runtime.topJournalError;return}
  if(!runtime.topJournalResult){status.textContent='选择领域和时间范围后获取最新文章';return}
  status.textContent=`${runtime.topJournalResult.label||runtime.topJournalFields[runtime.topJournalField]} · ${runtime.topJournalResult.count||0} 条`+(runtime.topJournalResult.warnings?.length?` · ${runtime.topJournalResult.warnings.length} 个来源暂不可用`:'');
  if(!runtime.topJournalResult.items?.length){list.append(runtime.el('p','hint','该时间范围内没有获取到文章'));return}
  for(const candidate of runtime.topJournalResult.items){const card=runtime.el('article','top-journal-card');const title=runtime.el('strong','top-journal-title',candidate.title||'未命名');card.append(title,runtime.el('p','hint',topJournalCandidateMeta(candidate)));if(candidate.doi)card.append(runtime.link('DOI '+candidate.doi,candidate.url));const actions=runtime.el('div','top-journal-actions');const exists=runtime.workspace.data.items.some(item=>candidate.doi&&String(item.doi||'').toLowerCase()===String(candidate.doi).toLowerCase());actions.append(runtime.btn(exists?'已在资料库':'加入资料库',()=>exists?null:importTopJournalCandidate(candidate),exists?'text-btn':'outline'));actions.append(runtime.oaControl(candidate));card.append(actions);list.append(card)}
 };
 const loadTopJournals=async()=>{
  if(runtime.topJournalLoading||runtime.workspace.busy||runtime.session.expired)return;const owner=runtime.session.user?.id,epoch=runtime.session.epoch,chosenField=runtime.topJournalField,chosenDays=runtime.topJournalDays;const current=()=>!runtime.session.expired&&owner===runtime.session.user?.id&&epoch===runtime.session.epoch&&chosenField===runtime.topJournalField&&chosenDays===runtime.topJournalDays;runtime.topJournalLoading=true;runtime.topJournalError='';paint();
  try{const result=await runtime.api('/api/top-journals/latest',{method:'POST',body:JSON.stringify({field:runtime.topJournalField,days:runtime.topJournalDays,rows:5})});if(!current())return;runtime.topJournalResult=result}
  catch(error){if(current())runtime.topJournalError=error.message||'获取失败'}finally{runtime.topJournalLoading=false;if(current()&&section.isConnected)paint()}
 };
 paint();return section
}
return {topJournalCandidateMeta,topJournalItem,importTopJournalCandidate,syncAutoBulletin,topJournalPanel};
}
