export function createLibraryFileOperations(host){
function pickFile(standalone){
 if(host.workspace.busy||host.session.expired||!host.workspace.data)return;
 const itemId=host.route.selected,owner=host.session.user?.id,epoch=host.session.epoch,targetCollection=host.route.collection===host.TRASH?'all':host.route.collection;
 const target=()=>host.workspace.data?.items.find(item=>item.id===itemId&&!item.deletedAt);
 if(!standalone&&!target())return;
 host.openMacFilePicker(standalone?{title:'新文件',attachments:[]}:target(),{onSubmit:async(file,active)=>{
  const current=()=>active()&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch;
  if(!current())return false;
  if(standalone)return uploadStandaloneFile(file,targetCollection,owner);
  if(!target())return false;
  if(host.libraryDrafts.get(itemId)?.dirty&&!await host.saveLibraryDraft(itemId))return false;
  if(!current()||!target())return false;
  return host.uploadAttachment(itemId,file);
 }});
}
async function uploadStandaloneFile(file,targetCollection=host.route.collection,expectedOwner=host.session.user?.id){if(!file||host.workspace.busy||host.session.expired||host.session.user?.id!==expectedOwner)return false;const owner=host.session.user?.id,epoch=host.session.epoch,navigation=host.libraryNavigationKey();host.lock(true);try{const result=await host.api('/api/files'+(targetCollection!=='all'?'?collectionId='+encodeURIComponent(targetCollection):''),{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':file.type||'application/octet-stream'}});if(host.session.expired||host.session.user?.id!==owner||host.session.epoch!==epoch)return false;if(!result.state||result.revision===undefined||!result.itemId)throw Error('文件保存响应不完整，请刷新核实');const verified=await host.verifyLibraryMutation(result,owner);if(host.session.expired||host.session.user?.id!==owner||host.session.epoch!==epoch||verified.revision<host.workspace.revision)return false;host.workspace.data=verified.state;host.workspace.revision=verified.revision;const stillHere=navigation===host.libraryNavigationKey();if(stillHere){host.route.selected=result.itemId;host.selectedAttachment=result.attachment?.id||null;host.route.view='library';host.render()}host.notify('文件已添加');if(stillHere&&result.attachment&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(file.name))void host.previewAttachment(result.attachment);return true}catch(error){if(host.session.user?.id===owner&&host.session.epoch===epoch)host.notify(error.message,true);return false}finally{if(host.session.user?.id===owner&&host.session.epoch===epoch)host.lock(false)}}
function libraryLinkEditor(attach){
 if(host.workspace.busy||host.session.expired||!host.workspace.data)return;
 const target=attach?host.route.selected:null,owner=host.session.user?.id,epoch=host.session.epoch,collectionIds=host.filedIn();
 const sameSession=()=>!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch;
 const targetExists=()=>!attach||host.workspace.data?.items.some(item=>item.id===target&&!item.deletedAt);
 if(!targetExists())return;
 host.openLibraryEditor(attach?'附加网页链接':'添加网页链接',async form=>{
  if(!sameSession()||host.workspace.busy)return false;
  if(!targetExists())throw Error('所属条目已移除，请重新选择');
  const currentEditor=host.editorGuard(),navigation=host.libraryNavigationKey(),url=String(form.get('url')||'').trim(),title=String(form.get('title')||'').trim()||url;
  let parsed;try{parsed=new URL(url)}catch{throw Error('请输入完整 HTTP 或 HTTPS 地址')}
  if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('链接只支持无登录凭证的 HTTP 或 HTTPS 地址');
  const finish=id=>{if(currentEditor()){if(navigation===host.libraryNavigationKey()){host.route.selected=id;host.render()}host.$('#editor').close()}};
  if(attach){
   host.lock(true);
   try{
    const result=await host.api('/api/attachment-links',{method:'POST',body:JSON.stringify({itemId:target,name:title,url:parsed.href,revision:host.workspace.revision})});
    if(!sameSession())return false;
    const verified=await host.verifyLibraryMutation(result,owner);
    if(!sameSession())return false;
    if(verified.revision<host.workspace.revision)throw Error('已收到更新的资料版本，请刷新后查看');
    host.workspace.data=verified.state;host.workspace.revision=verified.revision;finish(target);return true;
   }finally{if(sameSession())host.lock(false)}
  }
  const next=host.clone(host.workspace.data),id=host.uid();
  next.items.unshift({id,title,type:'webpage',url:parsed.href,authors:'',date:'',doi:'',abstract:'',note:'',tags:[],collectionIds:collectionIds.filter(id=>next.collections.some(collection=>collection.id===id)),links:[],attachments:[],versions:[]});
  const saved=await host.mutate(next,'已添加网页链接',{renderResult:false});
  if(saved&&sameSession())finish(id);return saved&&sameSession();
 });
 host.field('url','网址','','url',true).required=true;host.field('title','标题（可选）','','text',true);
}
return {pickFile,uploadStandaloneFile,libraryLinkEditor};
}
