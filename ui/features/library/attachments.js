const identifiedTypeLabels={'journal-article':'期刊文章','book-chapter':'图书章节','book-section':'图书章节','proceedings-article':'会议论文','posted-content':'预印本','preprint':'预印本','book':'图书','monograph':'专著','report':'报告','dissertation':'学位论文','dataset':'数据集','peer-review':'同行评审','reference-entry':'参考条目','article':'研究论文','review':'综述'};
// Explicit runtime ports keep this component independently testable.
export function createAttachmentController(runtime){
let identifyDialog=null,dialogScope=null;
const capture=()=>({owner:runtime.session.user?.id,epoch:runtime.session.epoch,navigation:runtime.libraryNavigationKey(),revision:runtime.workspace.revision,data:runtime.workspace.data});
const current=scope=>scope&&!runtime.session.expired&&scope.owner===runtime.session.user?.id&&scope.epoch===runtime.session.epoch;
const visible=scope=>current(scope)&&scope.navigation===runtime.libraryNavigationKey();

function closeIdentifyDialog(){const dialog=identifyDialog;identifyDialog=null;dialogScope=null;try{dialog?.close()}catch{}dialog?.remove?.()}
function identifyCandidateMeta(candidate){return [candidate.authors,candidate.journal,candidate.date].filter(Boolean).join(' · ')||'—'}
function openIdentifyDialog(item,attachment,result){
 closeIdentifyDialog();dialogScope=capture();
 const dialog=runtime.el('dialog','identify-dialog');dialog.id='identifyDialog';dialog.setAttribute('aria-label','从 PDF 检索文献信息');
 const head=runtime.el('div','modal-head');runtime.append(head,runtime.el('h2','','从 PDF 检索文献信息'),runtime.btn('×',closeIdentifyDialog,'icon-button'));
 dialog.append(head,runtime.el('p','hint','附件：'+(attachment.name||'PDF')+(result.hints?.doi?' · DOI '+result.hints.doi:'')));
 const list=runtime.el('div','identify-results'),terms=runtime.evidenceSearchTerms(result.hints?.query,[result.hints?.doi,result.hints?.pmid,result.hints?.pmcid,result.hints?.arxiv]);
 if(!result.candidates.length)list.append(runtime.el('p','notice-box',result.reason||'没有找到足够可靠的匹配。请核对 PDF 文字，或先补充 DOI/标题后重试。'));
 result.candidates.forEach(candidate=>{const card=runtime.el('article','identify-card');runtime.append(card,runtime.hitEl('h3','',candidate.title,terms),runtime.hitEl('p','meta',identifyCandidateMeta(candidate),terms),runtime.hitEl('p','hint',(candidate.doi?'DOI '+candidate.doi:'无 DOI')+' · 来源 '+(candidate.source||'Crossref'),terms));const kinds={doi:'DOI 精确匹配',arxiv:'arXiv 精确匹配',pmid:'PubMed 精确匹配',pmcid:'PMC 精确匹配'},kind=candidate.match?.kind,match=kinds[kind]||(kind==='title'?'标题匹配 '+Math.round((candidate.match.score||0)*100)+'%':'');if(match)card.append(runtime.el('span','identify-match',match));const row=runtime.el('div','identify-actions');row.append(runtime.btn('填入资料',()=>applyIdentifiedMetadata(item,candidate),'primary'));if(runtime.safeURL(candidate.url)){const external=runtime.link('打开原文',candidate.url);external.className='outline';row.append(external)}card.append(row);list.append(card)});
 dialog.append(list);
 const actions=runtime.el('div','modal-actions');actions.append(runtime.btn('关闭',closeIdentifyDialog,'outline'));dialog.append(actions);
 document.body.append(dialog);dialog.showModal();identifyDialog=dialog;dialog.addEventListener('close',()=>{if(identifyDialog===dialog)closeIdentifyDialog()});
}
async function identifyAttachment(item,attachment,{auto=false}={}){
 if(runtime.session.expired||runtime.workspace.busy||!runtime.workspace.data)return false;
 const scope=capture();runtime.lock(true);
 try{
  const result=await runtime.api('/api/attachments/'+encodeURIComponent(attachment.id)+'/identify',{method:'POST',body:JSON.stringify({itemId:item.id})});
  if(!visible(scope)||scope.revision!==runtime.workspace.revision||scope.data!==runtime.workspace.data)return false;
  if(!runtime.workspace.data.items.some(value=>value.id===item.id&&(value.attachments||[]).some(file=>file.id===attachment.id)))return false;
  if(!Array.isArray(result.candidates)||!result.hints)throw Error('检索结果不完整，请重试');
  openIdentifyDialog(item,attachment,result);return true;
 }catch(error){if(visible(scope))runtime.notify(auto&&/没有可检索/.test(error.message)?'PDF 已上传，但没有可识别文字；请手动补充标题或 DOI。':error.message,true);return false}
 finally{if(current(scope))runtime.lock(false)}
}
async function applyIdentifiedMetadata(item,candidate){
 const scope=dialogScope,dialog=identifyDialog;
 if(runtime.workspace.busy||!visible(scope)||!dialog?.open||!runtime.workspace.data)return false;
 if(scope.revision!==runtime.workspace.revision||scope.data!==runtime.workspace.data){runtime.notify('资料已变化，请重新识别文献信息',true);return false}
 if(runtime.libraryDrafts.get(item.id)?.dirty){runtime.notify('请先保存或放弃当前编辑，再填入文献信息',true);return false}
 const next=runtime.clone(runtime.workspace.data),target=next.items.find(value=>value.id===item.id);
 if(!target){runtime.notify('条目已不存在，请刷新后重试',true);return false}
 for(const key of ['title','authors','date','type','doi','url','abstract','journal'])if(typeof candidate[key]==='string'&&candidate[key].trim())target[key]=candidate[key].trim();
 if(candidate.type)target.type=identifiedTypeLabels[candidate.type]||candidate.type;
 if(candidate.doi)target.url='https://doi.org/'+candidate.doi;
 const saved=await runtime.mutate(next,'已填入文献信息');
 if(saved&&visible(scope)&&identifyDialog===dialog){closeIdentifyDialog();runtime.route.selected=item.id}
 return Boolean(saved);
}
async function uploadAttachment(id,file){
 if(!file||runtime.workspace.busy||runtime.session.expired||!runtime.workspace.data)return false;
 const scope=capture();let uploaded=null;runtime.lock(true);
 try{
  const result=await runtime.api('/api/attachments?itemId='+encodeURIComponent(id),{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':file.type||'application/octet-stream'}});
  if(!current(scope))return false;
  const verified=await runtime.verifyLibraryMutation(result,scope.owner);
  if(!current(scope)||verified.revision<runtime.workspace.revision)return false;
  runtime.workspace.data=verified.state;runtime.workspace.revision=verified.revision;uploaded=result.attachment;
  runtime.render();runtime.notify('附件已上传到云端');
 }catch(error){if(current(scope))runtime.notify(error.message,true);return false}
 finally{if(current(scope))runtime.lock(false)}
 if(uploaded&&/\.pdf$/i.test(uploaded.name||'')&&visible(scope)){
  const item=runtime.workspace.data.items.find(value=>value.id===id);
  if(item)await identifyAttachment(item,uploaded,{auto:true});
 }
 return true;
}
return {closeIdentifyDialog,identifyCandidateMeta,openIdentifyDialog,identifyAttachment,applyIdentifiedMetadata,uploadAttachment};
}
