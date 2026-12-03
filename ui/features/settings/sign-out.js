// Confirmation and network work are scoped to the account that requested sign-out.
export function createSignOutController(host) {
  let pending = false;
  async function signOut(destination) {
    if (pending) return false;
    if (host.workspace.busy) {host.notify('请等待当前操作结束后再退出', true); return false}
    const scope = {owner: host.session.user?.id, epoch: host.session.epoch,
      data: host.workspace.data, revision: host.workspace.revision};
    const current = () => scope.owner === host.session.user?.id && scope.epoch === host.session.epoch;
    pending = true;
    let locked = false;
    try {
      if (host.hasUnsaved() && !await host.promptDialog({title: '退出登录',
        message: '退出后未保存的内容会丢失。确定退出？', confirmLabel: '退出登录', destructive: true})) return false;
      if (!current()) return false;
      if (host.workspace.busy || scope.data !== host.workspace.data || scope.revision !== host.workspace.revision) {
        host.notify('资料状态已变化，请重新确认退出', true); return false;
      }
      host.lock(true); locked = true;
      await host.api('/api/auth/sign-out', {method: 'POST', body: JSON.stringify({})}, true);
      if (!current()) return false;
      host.clearLocalState();
      host.navigate(destination);
      return true;
    } catch (error) {
      if (current()) host.notify(error.message || '退出未完成，请重试', true);
      return false;
    } finally {
      if (locked && current()) host.lock(false);
      pending = false;
    }
  }
  return {signOut};
}
