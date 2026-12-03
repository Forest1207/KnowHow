/** View data only; workspace mutation and tree ownership remain in the library. */
export function collectionRows({collections, visibleRows, items, inLibrary, selected, folded, rootFolded}) {
  const live = items.filter(item => !item.deletedAt), counts = new Map();
  const parents = new Set(collections.map(row => row.parentId).filter(Boolean));
  for (const item of live) for (const id of new Set(item.collectionIds || [])) counts.set(id, (counts.get(id) || 0) + 1);
  return [{id:'all', name:inLibrary ? '我的文库' : '全部条目', depth:-1}, ...visibleRows].map(row => ({
    ...row,
    active:inLibrary && selected === row.id,
    count:row.id === 'all' ? live.length : counts.get(row.id) || 0,
    hasChildren:row.id === 'all' ? collections.length > 0 : parents.has(row.id),
    expanded:row.id === 'all' ? !rootFolded : !folded.has(row.id),
  }));
}
