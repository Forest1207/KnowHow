import {createTagsController} from './tags.js';
import {visibleLibraryItems} from './list-model.mjs';
import {renderLibraryTable} from './Table.jsx';
import {unmountReact} from '../../core/react-mount.jsx';

export function createListController(runtime) {
  const {renderLibraryTags}=createTagsController(runtime);
  let surface=null;
  function chooseLibraryItem(id,focusIndex=null) {
    runtime.route.selected=id;
    renderLibraryResults(focusIndex);
    if(focusIndex===null&&matchMedia('(max-width: 1000px)').matches)runtime.$('#libraryDetail')?.focus();
  }
  function refreshLibraryList() {renderLibraryResults(null,true)}
  function renderLibraryResults(focusIndex=null,preserveInspector=false) {
    runtime.closeReferenceCard();runtime.closeCollectionMenu();
    const w=runtime.$('#workspace');if(!w||!runtime.workspace.data)return;
    const {items,itemIds,terms}=visibleLibraryItems({state:runtime.workspace.data,drafts:runtime.libraryDrafts,session:runtime.session,route:runtime.route,sort:runtime.sort,inCollection:runtime.inCollection});
    if(!items.some(item=>item.id===runtime.route.selected))runtime.route.selected=null;
    const owner=runtime.session.user?.id,epoch=runtime.session.epoch,collection=runtime.route.collection;
    if(!surface||surface.host!==w||surface.owner!==owner||surface.epoch!==epoch) {
      if(surface)unmountReact(surface.list);
      const list=runtime.el('section','list');list.setAttribute('aria-label','资料条目');
      w.replaceChildren(list);surface={host:w,list,owner,epoch};
    }
    const {list}=surface,scope=surface,token={},data=runtime.workspace.data,revision=runtime.workspace.revision,query=runtime.route.query,tag=runtime.route.tag;
    scope.token=token;
    let visible=new Map(items.map(item=>[item.id,item])),visibleData=data,visibleRevision=revision;
    const current=()=>surface===scope&&scope.token===token&&w.isConnected&&runtime.$('#workspace')===w&&!runtime.session.expired&&owner===runtime.session.user?.id&&epoch===runtime.session.epoch&&runtime.route.view==='library'&&collection===runtime.route.collection&&query===runtime.route.query&&tag===runtime.route.tag;
    const exists=(id,fileId)=>{
      if(visibleData!==runtime.workspace.data||visibleRevision!==runtime.workspace.revision) {
        visibleData=runtime.workspace.data;visibleRevision=runtime.workspace.revision;
        visible=new Map(visibleLibraryItems({state:visibleData,drafts:runtime.libraryDrafts,session:runtime.session,route:runtime.route,sort:runtime.sort,inCollection:runtime.inCollection}).items.map(item=>[item.id,item]));
      }
      const item=visible.get(id);
      return Boolean(current()&&item&&(!fileId||(item.attachments||[]).some(file=>file.id===fileId)));
    };
    const actions={
      select:(id,index=null)=>{if(exists(id)){runtime.selectedAttachment=null;chooseLibraryItem(id,index)}},
      context:(event,id,fileId)=>{if(exists(id,fileId))runtime.openLibraryItemContext(event,id,fileId)},
      drag:(event,drag)=>{if(exists(drag.itemId||drag.id,drag.kind==='attachment'?drag.id:null))runtime.startLibraryDrag(event,{...drag,from:collection});else event.preventDefault()},
      endDrag:runtime.endLibraryDrag,
      bindDrop:(node,target)=>runtime.libraryDropTarget(node,target,()=>exists(target.id)),
      trash:id=>{if(exists(id))runtime.trashLibraryItem(id)},
      attachments:(id,fileId)=>{if(exists(id,fileId)){runtime.route.detailTab='connections';runtime.selectedAttachment=fileId;chooseLibraryItem(id)}},
      file:(id,fileId)=>{if(exists(id,fileId)){runtime.selectedAttachment=fileId;renderLibraryResults()}},
      sort:key=>{if(current()){runtime.sort=key;renderLibraryResults()}},
      clear:()=>{if(current()){runtime.route.query='';runtime.route.tag='';runtime.route.collection='all';runtime.render()}}
    };
    w.dataset.selected=runtime.route.selected?'true':'false';
    const trash=collection===runtime.TRASH;
    list.oncontextmenu=trash?event=>{if(current()&&!event.target.closest?.('tr.item,.library-file-row'))runtime.openTrashContext(event)}:null;
    list.onkeydown=trash?event=>{if(current()&&event.target===list&&runtime.isContextKey(event))runtime.openTrashContext(event)}:null;
    if(trash){list.tabIndex=0;list.setAttribute('aria-haspopup','menu');list.setAttribute('aria-keyshortcuts','Shift+F10')}
    else{list.removeAttribute('tabindex');list.removeAttribute('aria-haspopup');list.removeAttribute('aria-keyshortcuts')}
    renderLibraryTable(list,{
      items:items.map(item=>{const remaining=runtime.hiddenSearchTerms(terms,item.title||'未命名条目',item.authors);return {item,remaining,displayType:runtime.itemDisplayType(item),snippet:runtime.searchHitSnippet(remaining,item.title||'未命名条目',item.authors,runtime.librarySearchFields(item))}}),
      itemIds,terms,selected:runtime.route.selected,selectedAttachment:runtime.selectedAttachment,sort:runtime.sort,actions,
      icons:Object.fromEntries(['file','attachment'].map(name=>[name,runtime.libraryGlyph(name).innerHTML])),
      emptyText:trash&&!runtime.route.query&&!runtime.route.tag?'回收站是空的':runtime.workspace.data.items.length?'没有匹配的条目':'暂无资料',
      canClear:Boolean(runtime.workspace.data.items.length&&!trash),focus:focusIndex!==null?{id:items[focusIndex]?.id}:null
    });
    const item=items.find(row=>row.id===runtime.route.selected);
    const inspectorKey=JSON.stringify([item?.id,item?null:Boolean(items.length),runtime.selectedAttachment,item?.attachments,item?.ai,item?.versions,runtime.workspace.data.collections,runtime.libraryDrafts.get(item?.id)?.review]);
    const keep=scope.inspector?.isConnected&&scope.inspectorKey===inspectorKey&&(scope.inspectorRevision===revision||preserveInspector);
    if(!keep) {
      runtime.disposeReferences?.();runtime.disposeLibraryInspector?.();runtime.disposeAttachmentInfo();
      for(const child of [...w.children])if(child!==list)child.remove();
      const d=runtime.el('section','detail library-inspector');d.id='libraryDetail';d.tabIndex=-1;d.setAttribute('aria-label','条目详情');
      if(item){
        d.append(runtime.btn('‹ 返回列表',()=>{if(!runtime.session.expired&&runtime.session.epoch===epoch&&runtime.session.user?.id===owner&&w.isConnected){runtime.route.selected=null;renderLibraryResults(0)}},'text-btn library-detail-back'));
        const file=(item.attachments||[]).find(file=>file.id===runtime.selectedAttachment);
        if(file)runtime.libraryAttachmentInspector(d,item,file);else runtime.libraryInspector(d,item);
      }else runtime.append(d,runtime.el('div','library-inspector-empty',items.length?'选择条目查看详情':'此视图中没有条目'));
      runtime.mountLibraryInspectorRail(d,Boolean(item));w.append(d);
      scope.inspector=d;scope.inspectorKey=inspectorKey;
    }
    if(keep&&preserveInspector&&item)runtime.refreshInspectorMetrics?.(item);
    scope.inspectorRevision=revision;
    for(const selector of ['#libraryAttachButton','#libraryAttachLinkButton']){
      const button=runtime.$(selector);if(button){button.disabled=!runtime.workspace.data.items.some(item=>item.id===runtime.route.selected);button.dataset.uiDisabled=String(button.disabled)}
    }
    runtime.libraryDraftStatus(runtime.route.selected);runtime.rememberReading();
  }
  return {renderLibraryTags,chooseLibraryItem,renderLibraryResults,refreshLibraryList};
}
