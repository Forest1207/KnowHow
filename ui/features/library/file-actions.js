// File mutations share the workspace revision contract; confirmations do not hold its lock.
export function createLibraryFileActions(runtime) {
  const ready = () => !runtime.workspace.busy && !runtime.session.expired && !!runtime.workspace.data;
  const capture = () => ({owner: runtime.session.user?.id, epoch: runtime.session.epoch,
    revision: runtime.workspace.revision, data: runtime.workspace.data});
  const current = scope => !runtime.session.expired && scope.owner === runtime.session.user?.id && scope.epoch === runtime.session.epoch;
  const unchanged = scope => ready() && current(scope) && scope.revision === runtime.workspace.revision && scope.data === runtime.workspace.data;

  async function execute(scope, path, body, apply, errorMessage) {
    if (!unchanged(scope)) return false;
    runtime.lock(true);
    try {
      const result = await runtime.api(path, {method: 'POST', body: JSON.stringify({...body, revision: scope.revision})});
      if (!current(scope)) return false;
      const verified = await runtime.verifyLibraryMutation(result, scope.owner);
      if (!current(scope) || verified.revision < runtime.workspace.revision) return false;
      runtime.workspace.data = verified.state;
      runtime.workspace.revision = verified.revision;
      return apply(verified, result);
    } catch (error) {
      if (current(scope)) runtime.notify(errorMessage(error), true);
      return false;
    } finally {
      if (current(scope)) runtime.lock(false);
    }
  }

  async function purgeLibraryItems(ids) {
    if (!ready() || !Array.isArray(ids) || (!ids.length && !runtime.pendingAttachmentCleanup)) return false;
    const scope = capture(), targets = [...new Set(ids)];
    if (targets.some(id => !scope.data.items.some(item => item.id === id && item.deletedAt))) {
      runtime.notify('删除范围已变化，请重新查看回收站', true); return false;
    }
    const one = targets.length === 1 && scope.data.items.find(item => item.id === targets[0]);
    if (targets.length && !await runtime.promptDialog({title: '彻底删除资料', destructive: true, confirmLabel: '彻底删除',
      message: (one ? '彻底删除“' + (one.title || '未命名条目') + '”' : '彻底删除回收站中的 ' + targets.length + ' 个条目') + '及其未被其他条目使用的附件？此操作无法撤销。'})) return false;
    return execute(scope, '/api/trash/purge', {itemIds: targets, confirmed: true}, (verified, result) => {
      runtime.pendingAttachmentCleanup = Number.isInteger(verified.cleanupPending) && verified.cleanupPending >= 0 ? verified.cleanupPending
        : Number.isInteger(result.cleanupPending) && result.cleanupPending >= 0 ? result.cleanupPending : result.complete === true ? 0 : -1;
      for (const id of targets) runtime.libraryDrafts.delete(id);
      runtime.render();
      runtime.notify(runtime.pendingAttachmentCleanup ? '条目已移除，部分附件尚未清理完成，请在回收站重试清理。' : '已彻底删除', runtime.pendingAttachmentCleanup !== 0);
      return !runtime.pendingAttachmentCleanup;
    }, error => error.message + ' 请刷新回收站核实清理状态。');
  }

  async function moveLibraryAttachment(attachmentId, fromItemId, toItemId) {
    if (!ready()) return false;
    const scope = capture(), target = scope.data.items.find(item => item.id === toItemId);
    return execute(scope, '/api/attachments/move', {attachmentId, fromItemId, toItemId}, () => {
      if (runtime.selectedAttachment === attachmentId) runtime.route.selected = toItemId;
      runtime.render(); runtime.notify('附件已移到“' + (target?.title || '未命名条目') + '”'); return true;
    }, error => error.message);
  }

  async function deleteLibraryAttachment(item, attachment) {
    if (!ready()) return false;
    const scope = capture(), itemId = item.id, attachmentId = attachment.id;
    if (!await runtime.promptDialog({title: '移到回收站', confirmLabel: '移到回收站', destructive: true,
      message: '将附件“' + (attachment.name || attachment.filename || '附件') + '”移到回收站？恢复后作为独立文件。'})) return false;
    if (!unchanged(scope)) return false;
    runtime.libraryUndoStack = [];
    return execute(scope, '/api/attachments/delete', {attachmentId, itemId}, () => {
      runtime.route.selected = itemId; runtime.selectedAttachment = null;
      runtime.render(); runtime.notify('附件已移到回收站'); return true;
    }, () => '附件移动结果尚未核实，请刷新资料库后查看回收站。');
  }
  return {purgeLibraryItems, moveLibraryAttachment, deleteLibraryAttachment};
}
