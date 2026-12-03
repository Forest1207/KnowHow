export function createLeaveController(runtime) {
  async function leave() {
    const {ctx} = runtime;
    if (!ctx.active || ctx.leaving) return;
    ctx.leaving = true;
    try {
      if (runtime.hasDirty()) {
        if (!await runtime.host.confirm({title: '返回白板列表',
          message: '仍有未同步内容，将保存为本地草稿后返回。', confirmLabel: '保存草稿并返回'})) return;
        if (!ctx.active) return;
        const elements = ctx.elements, files = ctx.files, background = ctx.appState.viewBackgroundColor, pending = ctx.pending;
        if (!await runtime.persist() || !ctx.active) return;
        if (ctx.elements !== elements || ctx.files !== files || ctx.appState.viewBackgroundColor !== background || ctx.pending !== pending) {
          runtime.setError('白板已更新，请再次返回以保存最新草稿'); return;
        }
      }
      if (ctx.active) runtime.back();
    } catch (error) {
      if (ctx.active) runtime.setError(error.message || '草稿保存未完成，请重试');
    } finally {ctx.leaving = false}
  }
  return {leave};
}
