/** Collection mutations and editor lifetimes share the workspace's revision contract. */
export function createCollectionController(host) {
  let pending = false;
  const snapshot = () => ({owner:host.session.user?.id, epoch:host.session.epoch, revision:host.workspace.revision});
  const sameSession = scope => !host.session.expired && scope.owner === host.session.user?.id && scope.epoch === host.session.epoch;
  async function collectionCommand(command, args, expectedRevision=host.workspace.revision, expectedOwner=host.session.user?.id, expectedEpoch=host.session.epoch) {
    if (pending || host.workspace.busy || host.session.expired || !host.workspace.data) return false;
    const scope = {owner:expectedOwner,epoch:expectedEpoch,revision:expectedRevision};
    if (!sameSession(scope) || host.workspace.revision !== scope.revision) {
      host.notify('资料或账号已变化，请重新确认操作范围', true); return false;
    }
    pending = true;host.lock(true);
    try {
      const result = await host.api('/api/collections/operate', {method:'POST',body:JSON.stringify({command,...args,revision:scope.revision})});
      if (!sameSession(scope)) return false;
      const verified = await host.verifyLibraryMutation(result,scope.owner);
      if (!sameSession(scope)) return false;
      if (verified.revision < host.workspace.revision) throw Error('已收到更新的资料版本，请刷新后查看');
      host.workspace.data = verified.state;host.workspace.revision = verified.revision;
      if (!host.knownCollection(host.route.collection)) host.route.collection = 'all';
      host.render();return true;
    } catch (error) {
      if (sameSession(scope)) host.notify(error.message, true);
      return false;
    } finally {
      pending = false;
      if (sameSession(scope)) host.lock(false);
    }
  }
  function collectionEdit(command, id=null) {
    if (!host.workspace.data || host.workspace.busy || host.session.expired) return;
    host.closeCollectionMenu();
    const scope = snapshot(), item = host.workspace.data.collections.find(row => row.id === id);
    if (id && !item) return;
    const titles = {rename:'重命名分类',create:'新建分类',move:'移动分类',copy:'复制分类'};
    if (!titles[command]) return;
    host.openLibraryEditor(titles[command], async form => {
      const current = host.editorGuard();
      const args = {id,name:form.get('name')?.trim(),parentId:form.get('parentId') || null};
      if (await collectionCommand(command,args,scope.revision,scope.owner,scope.epoch)) {
        if (current()) host.$('#editor').close();
      }
    });
    if (command !== 'move') host.field('name','分类名称',command === 'rename' ? item?.name : command === 'copy' ? (item?.name || '')+' 副本' : '', 'text', true).required = true;
    if (command !== 'rename') {
      const label = host.el('label','wide','位置'), select = host.el('select');select.name = 'parentId';
      const option = (name,value) => {const node = host.el('option','',name);node.value = value;select.append(node)};
      option('我的文库','');
      const forbidden = id && command === 'move' ? host.collectionSubtreeIds(id) : new Set();
      for (const row of host.collectionTreeRows(true)) if (!forbidden.has(row.id)) option('　'.repeat(row.depth)+row.name,row.id);
      select.value = command === 'create' ? id || '' : item?.parentId || '';
      label.append(select);host.$('#fields').append(label);
    }
  }
  function confirmCollectionDelete(id, withItems) {
    if (!host.workspace.data || host.workspace.busy || host.session.expired || !host.workspace.data.collections.some(row => row.id === id)) return;
    host.closeCollectionMenu();const scope = snapshot(), ids = host.collectionSubtreeIds(id);
    const affected = host.workspace.data.items.filter(item => item.collectionIds?.some(key => ids.has(key)));
    const shared = affected.filter(item => item.collectionIds.some(key => !ids.has(key))).length;
    host.openEditor(withItems ? '删除分类和条目' : '删除分类', async () => {
      const current = host.editorGuard();
      if (await collectionCommand(withItems ? 'deleteItems' : 'delete',{id,confirmed:true},scope.revision,scope.owner,scope.epoch)) {
        if (current()) host.$('#editor').close();
      }
    });
    host.$('#fields').append(host.el('p','wide',withItems
      ? `将删除 ${ids.size} 个分类及仅在这些分类中的 ${affected.length-shared} 条资料。另有 ${shared} 条资料也属于其他分类，将保留。`
      : `将删除 ${ids.size} 个分类，保留其中全部 ${affected.length} 条资料。`));
    host.$('#saveEditor').textContent = '确认删除';
  }
  return {collectionCommand,collectionEdit,confirmCollectionDelete};
}
