import {createLibrarySearchFilters} from './SearchFilters.jsx';
import {createIdentifierMenu} from './IdentifierMenu.jsx';
// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
let identifierView=null,searchFilters=null;
function bindLibraryMenus(bar){
 const menus=[...bar.querySelectorAll('details')],viewport=window.visualViewport;
 let active=null;
 function position(){
  if(!active?.open||!bar.isConnected)return;
  const anchor=active.querySelector('summary').getBoundingClientRect();
  const panel=active.lastElementChild;
  const margin=8,gap=6,isFilter=active.classList.contains('library-filter-menu');
  const left=isFilter?(viewport?.offsetLeft||0):0,top=isFilter?(viewport?.offsetTop||0):0;
  const width=(isFilter&&viewport?.width)||document.documentElement.clientWidth;
  const height=(isFilter&&viewport?.height)||window.innerHeight;
  const right=left+width,bottom=top+height;
  if(isFilter){
   if(anchor.right<=left||anchor.left>=right||anchor.bottom<=top||anchor.top>=bottom){active.open=false;return}
   panel.style.setProperty('--filter-available-width',Math.max(0,width-margin*2)+'px');
  }
  const below=bottom-anchor.bottom-gap-margin,above=anchor.top-top-gap-margin;
  const upwards=below<Math.min(panel.scrollHeight,240)&&above>below;
  panel.style.maxHeight=Math.max(0,upwards?above:below)+'px';
  const desiredLeft=isFilter?anchor.right-panel.offsetWidth:anchor.left;
  panel.style.left=Math.max(left+margin,Math.min(desiredLeft,right-panel.offsetWidth-margin))+'px';
  panel.style.top=(upwards?Math.max(top+margin,anchor.top-gap-panel.offsetHeight):Math.max(top+margin,anchor.bottom+gap))+'px';
 }
 function outside(e){if(active&&!active.contains(e.target))active.open=false}
 function escape(e){
  if(e.key==='Escape'&&active?.open){
   e.preventDefault();e.stopPropagation();active.open=false;active.querySelector('summary').focus();
  }
 }
 function release(){
  active=null;
  document.removeEventListener('pointerdown',outside,true);
  document.removeEventListener('keydown',escape,true);
  window.removeEventListener('resize',position);
  viewport?.removeEventListener('resize',position);viewport?.removeEventListener('scroll',position);
  document.removeEventListener('scroll',position,true);
  observer.disconnect();panelSize.disconnect();
 }
 const panelSize=new ResizeObserver(position);
 const observer=new MutationObserver(()=>{if(!bar.isConnected)release()});
 for(const menu of menus){
  menu.setAttribute('name','knowhow-library-options');
  menu.addEventListener('toggle',()=>{
   if(!menu.open||!bar.isConnected){if(active===menu)release();return}
   release();active=menu;position();if(menu.classList.contains('library-filter-menu'))panelSize.observe(menu.lastElementChild);
   document.addEventListener('pointerdown',outside,true);
   document.addEventListener('keydown',escape,true);
   window.addEventListener('resize',position);
   viewport?.addEventListener('resize',position);viewport?.addEventListener('scroll',position);
   document.addEventListener('scroll',position,true);
   observer.observe(document.getElementById('content'),{childList:true});
  });
 }
}
function libraryPopup(label,glyph){const menu=host.el('details','library-new-menu library-operation-menu'),summary=host.el('summary');summary.setAttribute('aria-label',label);summary.title=label;summary.append(host.libraryGlyph(glyph));menu.append(summary);const panel=host.el('div','library-operation-options');menu.append(panel);return {menu,panel}}
function libraryIdentifierMenu(){identifierView?.dispose();const {menu,panel}=libraryPopup('通过标识符添加','search');identifierView=createIdentifierMenu(host,menu,panel,addIdentifierCandidate);return menu}
async function addIdentifierCandidate(candidate,expectedOwner=host.session.user?.id,expectedEpoch=host.session.epoch){if(host.workspace.busy||host.session.expired||!host.workspace.data||host.session.user?.id!==expectedOwner||host.session.epoch!==expectedEpoch)return false;const duplicate=host.workspace.data.items.find(i=>candidate.doi&&i.doi?.toLowerCase()===candidate.doi.toLowerCase()||candidate.pmid&&i.pmid===candidate.pmid||candidate.isbn&&i.isbn===candidate.isbn||candidate.arxiv&&i.arxiv===candidate.arxiv);if(duplicate){if(!duplicate.deletedAt)host.attachIdentifierPdf(candidate,duplicate.id,expectedOwner);host.route.view='library';host.route.collection=duplicate.deletedAt?host.TRASH:'all';host.route.query='';host.route.tag='';host.route.selected=duplicate.id;host.render();return true}host.newLibraryItem(candidate.type||'document');const id=host.route.selected;for(const key of ['title','authors','date','type','doi','url','abstract','journal','pmid','pmcid','isbn','arxiv','pdfUrl'])if(typeof candidate[key]==='string'&&candidate[key])host.updateLibraryDraft(id,key,candidate[key]);const navigation=host.libraryNavigationKey(),saved=await host.saveLibraryDraft(id);if(host.session.expired||host.session.user?.id!==expectedOwner||host.session.epoch!==expectedEpoch)return false;if(saved){if(navigation===host.libraryNavigationKey())host.render();void host.attachIdentifierPdf(candidate,id,expectedOwner)}return saved}
function libraryFileMenu(){const {menu,panel}=libraryPopup('文件操作','attachment');const pick=standalone=>{menu.open=false;const itemId=host.route.selected,owner=host.session.user?.id,targetCollection=host.route.collection===host.TRASH?'all':host.route.collection;if(!standalone&&(!itemId||!host.workspace.data.items.some(i=>i.id===itemId)))return;const item=standalone?{title:'新文件',attachments:[]}:host.workspace.data.items.find(i=>i.id===itemId);host.openMacFilePicker(item,{onSubmit:async(file,active)=>{if(!active()||host.session.expired||host.session.user?.id!==owner)return false;if(standalone)return uploadStandaloneFile(file,targetCollection,owner);if(!host.workspace.data.items.some(i=>i.id===itemId))return false;if(host.libraryDrafts.get(itemId)?.dirty&&!await host.saveLibraryDraft(itemId))return false;if(!active()||host.session.expired||host.session.user?.id!==owner)return false;return host.uploadAttachment(itemId,file)}})};panel.append(host.btn('添加文件…',()=>pick(true),'text-btn'),host.btn('添加网页链接…',()=>{menu.open=false;libraryLinkEditor(false)},'text-btn'));const attach=host.btn('附加文件…',()=>pick(false),'text-btn');attach.id='libraryAttachButton';attach.disabled=!host.workspace.data.items.some(i=>i.id===host.route.selected);panel.append(attach);const url=host.btn('附加网页链接…',()=>{menu.open=false;libraryLinkEditor(true)},'text-btn');url.id='libraryAttachLinkButton';url.disabled=attach.disabled;panel.append(url);return menu}
async function uploadStandaloneFile(file,targetCollection=host.route.collection,expectedOwner=host.session.user?.id){if(!file||host.workspace.busy||host.session.expired||host.session.user?.id!==expectedOwner)return false;const owner=host.session.user?.id,epoch=host.session.epoch,navigation=host.libraryNavigationKey();host.lock(true);try{const result=await host.api('/api/files'+(targetCollection!=='all'?'?collectionId='+encodeURIComponent(targetCollection):''),{method:'POST',body:file,headers:{'X-Filename':encodeURIComponent(file.name),'Content-Type':file.type||'application/octet-stream'}});if(host.session.expired||host.session.user?.id!==owner||host.session.epoch!==epoch)return false;if(!result.state||result.revision===undefined||!result.itemId)throw Error('文件保存响应不完整，请刷新核实');const verified=await host.verifyLibraryMutation(result,owner);if(host.session.expired||host.session.user?.id!==owner||host.session.epoch!==epoch||verified.revision<host.workspace.revision)return false;host.workspace.data=verified.state;host.workspace.revision=verified.revision;const stillHere=navigation===host.libraryNavigationKey();if(stillHere){host.route.selected=result.itemId;host.selectedAttachment=result.attachment?.id||null;host.route.view='library';host.render()}host.notify('文件已添加');if(stillHere&&result.attachment&&/\.(pdf|png|jpe?g|md|markdown|txt)$/i.test(file.name))void host.previewAttachment(result.attachment);return true}catch(error){if(host.session.user?.id===owner&&host.session.epoch===epoch)host.notify(error.message,true);return false}finally{if(host.session.user?.id===owner&&host.session.epoch===epoch)host.lock(false)}}
function libraryLinkEditor(attach){const target=attach?host.route.selected:null;if(attach&&!host.workspace.data.items.some(i=>i.id===target))return;host.openLibraryEditor(attach?'附加网页链接':'添加网页链接',async form=>{const url=form.get('url').trim(),title=form.get('title').trim()||url;let parsed;try{parsed=new URL(url)}catch{throw Error('请输入完整 HTTP 或 HTTPS 地址')}if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('链接只支持无登录凭证的 HTTP 或 HTTPS 地址');if(attach){const owner=host.session.user?.id;host.lock(true);try{const result=await host.api('/api/attachment-links',{method:'POST',body:JSON.stringify({itemId:target,name:title,url:parsed.href,revision:host.workspace.revision})});if(host.session.expired||host.session.user?.id!==owner)return;const verified=await host.verifyLibraryMutation(result,owner);host.workspace.data=verified.state;host.workspace.revision=verified.revision;host.route.selected=target;host.render();host.$('#editor').close()}finally{host.lock(false)}}else{const n=host.clone(host.workspace.data);n.items.unshift({id:host.uid(),title,type:'webpage',url:parsed.href,authors:'',date:'',doi:'',abstract:'',note:'',tags:[],collectionIds:host.filedIn(),links:[],attachments:[],versions:[]});if(await host.mutate(n)){host.route.selected=n.items[0].id;host.render();host.$('#editor').close()}}});host.field('url','网址','','url',true).required=true;host.field('title','标题（可选）','','text',true)}
function libraryNewMenu(){const menu=host.el('details','library-new-menu'),summary=host.el('summary');summary.title='新建条目';summary.setAttribute('aria-label','新建条目');host.append(summary,host.libraryGlyph('new'),host.el('span','sr-only','＋ 新建条目'));menu.append(summary);const choices=host.el('div','library-type-menu');for(const[type,label]of host.libraryItemTypes)choices.append(host.btn(label,()=>{menu.open=false;host.newLibraryItem(type)},'text-btn'));menu.append(choices);return menu}
function library(p){
 searchFilters?.dispose();
 const bar=host.el('div','toolbar library-toolbar');bar.setAttribute('aria-label','资料库工具栏');
 bar.append(libraryNewMenu(),libraryIdentifierMenu(),libraryFileMenu());
 searchFilters=createLibrarySearchFilters(host);bar.append(searchFilters.search,searchFilters.filters);
 bindLibraryMenus(bar);p.append(bar);
 const workspace=host.el('div','workspace library-workspace');workspace.id='workspace';p.append(workspace);host.renderLibraryResults();
}

return {library};
}
