/** Keep the target picker and its asynchronous result bound to one editor/session. */
export function createAttachmentParentEditor(host){
 return function chooseAttachmentParent(item,attachment){
  const owner=host.session.user?.id,epoch=host.session.epoch,revision=host.workspace.revision;
  const targets=host.liveItems().filter(target=>target.id!==item.id);
  if(!targets.length||host.session.expired)return;
  host.openLibraryEditor('更改所属条目',async form=>{
   const current=host.editorGuard();
   if(host.session.expired||host.session.user?.id!==owner||host.session.epoch!==epoch||host.workspace.revision!==revision)throw Error('资料或账号已变化，请关闭后重新选择');
   const saved=await host.moveLibraryAttachment(attachment.id,item.id,form.get('itemId'));
   if(saved&&current())host.$('#editor').close();
  });
  const select=host.selectField('itemId','所属条目',targets.map(target=>[target.id,target.title||'未命名条目']),targets[0].id);
  select.parentElement.classList.add('wide');
 };
}
