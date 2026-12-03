export function createOwnerBootstrap(host) {
  let confirming = false;
  return async function bootstrapOwner() {
    if (confirming || host.pending || !host.config?.bootstrapAvailable) return false;
    const config = host.config;
    confirming = true;
    let submitting = false;
    try {
      if (!await host.confirm({title: '启用我的账户', message: '将当前 ChatGPT 账户设为 KnowHow 的所有者，并启用资料库与邀请管理？', confirmLabel: '确认启用'})) return false;
      if (host.pending || host.config !== config || !config.bootstrapAvailable) return false;
      host.message(''); host.setPending(true); submitting = true;
      await host.request('/api/auth/sign-out', {});
      await host.request('/api/owner/bootstrap', {confirmed: true});
      await host.enterWorkspace();
      return true;
    } catch (error) {
      host.message(error.message, true, true); return false;
    } finally {
      if (submitting) host.setPending(false);
      confirming = false;
    }
  };
}
