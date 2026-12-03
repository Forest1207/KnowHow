// Explicit runtime ports keep this component independently testable.
export function createDraftsController(runtime){
function draftCurrent(draft){return Boolean(draft)&&runtime.libraryDrafts.get(draft.item.id)===draft&&!runtime.session.expired&&draft.owner===runtime.session.user?.id&&draft.epoch===runtime.session.epoch}

function libraryDraft(item){if(runtime.libraryDrafts.has(item.id)&&(runtime.libraryDrafts.get(item.id).owner!==runtime.session.user?.id||runtime.libraryDrafts.get(item.id).epoch!==runtime.session.epoch))runtime.libraryDrafts.delete(item.id);if(runtime.libraryDrafts.has(item.id)&&!runtime.libraryDrafts.get(item.id).dirty){const clean=runtime.libraryDrafts.get(item.id);clean.item=runtime.clone(runtime.workspace.data.items.find(x=>x.id===item.id)||item);clean.base=runtime.clone(clean.item)}if(!runtime.libraryDrafts.has(item.id))runtime.libraryDrafts.set(item.id,{item:runtime.clone(item),base:runtime.clone(item),owner:runtime.session.user?.id,epoch:runtime.session.epoch,isNew:!runtime.workspace.data.items.some(x=>x.id===item.id),changed:new Set(),generation:0,dirty:false,error:''});return runtime.libraryDrafts.get(item.id)}
function savedDraftWorkspace(result,expectedRevision){
 if(!result?.state||result.revision!==expectedRevision+1)throw Error('保存响应不完整，请刷新核实');
 if(result.revision<runtime.workspace.revision)return {state:runtime.workspace.data,revision:runtime.workspace.revision};
 if(!runtime.workspaceResponseCanAdvance(result))throw Error('保存结果待核实');
 return result;
}
function libraryDraftStatus(id){
 const draft=runtime.libraryDrafts.get(id),box=runtime.$('#librarySaveState');
 if(!box||runtime.route.selected!==id||box.dataset.itemId!==id)return;
 const current=()=>box.isConnected&&runtime.route.selected===id&&draftCurrent(draft);
 runtime.renderDraftStatus(box,{error:draft?.error||'',busy:runtime.workspace.busy||runtime.session.expired,
  onRetry:()=>{if(current()&&!runtime.workspace.busy){draft.error='';saveLibraryDraft(id,draft)}},
  onReconcile:()=>{if(current())reconcileLibraryDraft(id)}
 });
}
function updateLibraryDraft(id,key,value,expectedDraft=null){const draft=runtime.libraryDrafts.get(id);if(!draftCurrent(draft)||(expectedDraft&&expectedDraft!==draft))return false;draft.item[key]=value;draft.changed.add(key);draft.generation++;draft.dirty=true;draft.error='';libraryDraftStatus(id)}
async function saveLibraryDraft(id,expectedDraft=null){
 const draft=runtime.libraryDrafts.get(id);if(!draftCurrent(draft)||(expectedDraft&&expectedDraft!==draft)||!draft.dirty||draft.error||draft.composing||runtime.session.expired||!runtime.workspace.data)return false;
 if(!draft.item.title.trim()){draft.error=draft.isNew?'':'标题不能为空，修改尚未保存';libraryDraftStatus(id);return false}
 if(draft.item.url&&!runtime.safeURL(draft.item.url)){draft.error='链接只支持 http 或 https';libraryDraftStatus(id);return false}
 if(runtime.workspace.busy||runtime.librarySaving){setTimeout(()=>saveLibraryDraft(id,draft),150);return false}
 const current=runtime.workspace.data.items.find(x=>x.id===id);if(!current&&!draft.isNew){draft.error='条目已不在当前资料库，未保存的内容仍保留';libraryDraftStatus(id);return false}if(draft.owner!==runtime.session.user?.id)return false;if(current&&[...draft.changed].some(key=>JSON.stringify(current[key])!==JSON.stringify(draft.base[key])&&JSON.stringify(current[key])!==JSON.stringify(draft.item[key]))){draft.error='此字段已在其他操作中修改，输入已保留；请核对后重新编辑';libraryDraftStatus(id);return false}const submittedFields=[...draft.changed],sentDraft=runtime.clone(draft.item),generation=draft.generation,owner=runtime.session.user?.id,epoch=runtime.session.epoch,snapshot=current?{...runtime.clone(current),...Object.fromEntries([...draft.changed].map(key=>[key,runtime.clone(draft.item[key])]))}:runtime.clone(draft.item),baseRevision=runtime.workspace.revision,next=runtime.clone(runtime.workspace.data);const index=next.items.findIndex(x=>x.id===id);if(index<0)next.items.unshift(snapshot);else next.items[index]=snapshot;
 runtime.librarySaving=true;runtime.lock(true);libraryDraftStatus(id);
 try{const result=await runtime.api('/api/state',{method:'PUT',body:JSON.stringify({state:next,revision:baseRevision})});if(!draftCurrent(draft))return false;const verified=savedDraftWorkspace(result,baseRevision);
 const committed=result.state.items.find(item=>item.id===id);
 const saved=verified.state.items.find(item=>item.id===id);
 if(!committed||!saved||submittedFields.some(key=>JSON.stringify(saved[key])!==JSON.stringify(committed[key])))throw Error('条目已再次修改，请核对；本地输入已保留');
 runtime.workspace.data=verified.state;runtime.workspace.revision=verified.revision;runtime.nav();runtime.renderLibraryTags();draft.isNew=false;if(draft.generation===generation){draft.item=runtime.clone(saved);draft.base=runtime.clone(saved);draft.changed.clear();draft.dirty=false;draft.error=''}else{const changes=Object.fromEntries(Object.keys(draft.item).filter(key=>JSON.stringify(draft.item[key])!==JSON.stringify(sentDraft[key])).map(key=>[key,draft.item[key]]));draft.item={...runtime.clone(saved),...changes};draft.base=runtime.clone(saved);draft.changed=new Set(Object.keys(changes))}runtime.refreshLibraryList();const attach=runtime.$('#libraryAttachButton');if(attach&&runtime.route.selected===id){attach.disabled=false;attach.dataset.uiDisabled='false'}const upload=runtime.$('#libraryDraftUpload');if(upload&&runtime.route.selected===id){upload.disabled=false;upload.dataset.uiDisabled='false'}return true
 }catch(error){if(!draftCurrent(draft))return false;draft.error=error.message||'保存失败，输入已保留';return false}finally{if(!runtime.session.expired&&owner===runtime.session.user?.id&&epoch===runtime.session.epoch){runtime.librarySaving=false;runtime.lock(false);libraryDraftStatus(id)}if(draftCurrent(draft)&&draft.dirty&&!draft.error&&!draft.composing)saveLibraryDraft(id,draft)}
}
async function reconcileLibraryDraft(id){
 const draft=runtime.libraryDrafts.get(id),owner=runtime.session.user?.id,epoch=runtime.session.epoch;
 if(!draftCurrent(draft)||runtime.workspace.busy)return;
 const sameSession=()=>!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
 runtime.lock(true);
 try{
  const result=await runtime.api('/api/state');if(!draftCurrent(draft))return;
  if(!result.state||!Number.isSafeInteger(result.revision)||result.revision<0||!runtime.workspaceResponseCanAdvance(result))throw Error('云端响应不完整');
  if(result.revision<runtime.workspace.revision)throw Error('已收到更新的资料版本，请重新核对');
  runtime.workspace.data=result.state;runtime.workspace.revision=result.revision;draft.review=true;runtime.renderLibraryResults();
 }catch(error){if(!draftCurrent(draft))return false;draft.error=error.message;libraryDraftStatus(id)}
 finally{if(sameSession()){runtime.lock(false);libraryDraftStatus(id)}}
}
function newLibraryItem(type='journal-article'){if(runtime.workspace.busy||!runtime.workspace.data)return;if(runtime.route.collection===runtime.TRASH)runtime.route.collection='all';if(runtime.route.view!=='library'){runtime.route.view='library';runtime.render()}const item={id:runtime.uid(),title:'',type,authors:'',date:'',doi:'',url:'',abstract:'',note:'',tags:[],collectionIds:runtime.filedIn(),links:[],attachments:[],versions:[],provenance:{source:'manual',retrievedAt:new Date().toISOString()},ai:{status:'not_connected'}};const draft=libraryDraft(item);draft.dirty=true;runtime.route.selected=item.id;runtime.renderLibraryResults();runtime.$('#libraryField-title')?.focus()}
return {libraryDraft,savedDraftWorkspace,libraryDraftStatus,updateLibraryDraft,saveLibraryDraft,reconcileLibraryDraft,newLibraryItem};
}
