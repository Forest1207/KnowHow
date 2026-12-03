import {renderTags} from './Tags.jsx';

export function tagCounts(items, inCollection) {
  const counts = new Map();
  for (const item of items.filter(inCollection)) for (const name of new Set(item.tags || [])) counts.set(name,(counts.get(name)||0)+1);
  return [...counts].sort((a,b)=>a[0].localeCompare(b[0],'zh-CN'));
}
export function createTagsController(host) {
  function renderLibraryTags() {
    const owner=host.session.user?.id,epoch=host.session.epoch,collection=host.route.collection,view=host.route.view;
    renderTags(host.$('#libraryTags'),{
      tags:tagCounts(host.workspace.data?.items || [],host.inCollection),selected:host.route.tag,
      onToggle:name=>{
        if(host.session.expired || owner!==host.session.user?.id || epoch!==host.session.epoch || collection!==host.route.collection || view!==host.route.view) return;
        if(!tagCounts(host.workspace.data?.items || [],host.inCollection).some(([tag])=>tag===name)) return;
        host.route.tag=host.route.tag===name?'':name;host.route.selected=null;host.render();
      }
    });
  }
  return {renderLibraryTags};
}
