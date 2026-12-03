import {renderAttachmentList,disposeAttachmentList} from './AttachmentList.jsx';
export function createAttachmentList(host,draft,container) {
  let disposed=false,pending=false;
  const id=draft.item.id,owner=host.session.user?.id,epoch=host.session.epoch;
  const current=()=>!disposed&&container.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.selected===id&&host.libraryDrafts.get(id)===draft;
  const item=()=>host.workspace.data.items.find(row=>row.id===id)||draft.isNew&&draft.item;
  const file=fileId=>current()&&(item()?.attachments||[]).find(row=>row.id===fileId);
  async function upload(selected) {
    if(!selected||pending||!current())return false;
    pending=true;
    try {
      if(draft.dirty&&!await host.saveLibraryDraft(id,draft))return false;
      if(!current()||!host.workspace.data.items.some(row=>row.id===id))return false;
      const saved=await host.uploadAttachment(id,selected);
      if(saved&&current())host.renderLibraryResults();
      return Boolean(saved);
    }catch(error){if(current())host.notify(error.message||'上传未完成，请重试',true);return false}
    finally{pending=false}
  }
  const actions={
    safeURL:host.safeURL,
    bindLink:(node,original)=>{
      if(original.kind==='link')host.routeToBrowser(node,original.url);
      const navigate=node.onclick;
      node.onclick=event=>{const latest=file(original.id);if(!latest||latest.kind!==original.kind||latest.url!==original.url){event.preventDefault();return}navigate?.call(node,event)};
    },
    preview:fileId=>{const latest=file(fileId);if(latest)host.previewAttachment(latest)},
    identify:fileId=>{const latest=file(fileId);if(latest)host.identifyAttachment(item(),latest)},
    add:()=>{if(current()&&item())host.openMacFilePicker(draft.item)},upload
  };
  renderAttachmentList(container,{files:draft.item.attachments||[],saved:host.workspace.data.items.some(row=>row.id===id),actions});
  return {upload,dispose(){disposed=true;disposeAttachmentList(container)}};
}
