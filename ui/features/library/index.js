import {createToolbarMenus} from './ToolbarMenus.jsx';
import {createLibraryFileOperations} from './file-operations.js';
import {createLibrarySearchFilters} from './SearchFilters.jsx';
import {createIdentifierMenu} from './IdentifierMenu.jsx';
// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
let identifierView=null,searchFilters=null,toolbarObserver=null;
const fileOperations=createLibraryFileOperations(host),toolbarMenus=createToolbarMenus(host,{libraryPopup,...fileOperations});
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
function library(p){
 toolbarObserver?.disconnect();searchFilters?.dispose();toolbarMenus.dispose();
 const bar=host.el('div','toolbar library-toolbar');bar.setAttribute('aria-label','资料库工具栏');
 bar.append(toolbarMenus.libraryNewMenu(),libraryIdentifierMenu(),toolbarMenus.libraryFileMenu());
 searchFilters=createLibrarySearchFilters(host);bar.append(searchFilters.search,searchFilters.filters);
 bindLibraryMenus(bar);p.append(bar);
 toolbarObserver=new MutationObserver(()=>{if(!bar.isConnected){toolbarMenus.dispose();toolbarObserver.disconnect()}});toolbarObserver.observe(p,{childList:true});
 const workspace=host.el('div','workspace library-workspace');workspace.id='workspace';p.append(workspace);host.renderLibraryResults();
}

return {library};
}
