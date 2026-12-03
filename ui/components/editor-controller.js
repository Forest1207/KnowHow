// Shared native editor shell. Feature callbacks retain their own mutation contracts.
export function createEditorShell(host) {
  let context = null, bound = false;
  const pending = new Set();
  const current = scope => scope && context === scope && host.editing === scope.handler && !host.session.expired
    && scope.owner === host.session.user?.id && scope.epoch === host.session.epoch && host.$('#editor').open;
  function guard() {const scope = context; return () => Boolean(current(scope))}
  function openEditor(name, handler) {
    host.canvasImportDismiss(); host.editorReturn = null;
    const dialog = host.$('#editor'), submit = host.$('#saveEditor');
    dialog.dataset.surface = ''; dialog.dataset.mode = 'edit'; dialog.scrollTop = 0;
    if (submit) {submit.hidden = false; submit.disabled = false; submit.textContent = '保存'}
    host.$('#cancelEditor').disabled = false; host.$('#cancelEditor').textContent = '取消';
    host.$('#modalTitle').textContent = name; host.$('#fields').replaceChildren();
    host.$('#editorError')?.remove(); host.$('#editForm').setAttribute('aria-busy', 'false');
    host.editing = handler;
    context = {handler, owner: host.session.user?.id, epoch: host.session.epoch};
    if (!dialog.open) dialog.showModal();
  }
  function field(name, label, value = '', type = 'text', wide = false) {
    const wrapper = host.el('label', wide ? 'wide' : '', label), input = host.el(type === 'textarea' ? 'textarea' : 'input');
    input.name = name; if (type !== 'textarea') input.type = type;
    input.value = value ?? ''; wrapper.append(input); host.$('#fields').append(wrapper); return input;
  }
  async function submit(event) {
    event.preventDefault(); const scope = context;
    if (!current(scope) || host.workspace.busy || pending.has(scope) || typeof scope.handler !== 'function') return;
    const form = host.$('#editForm'), button = host.$('#saveEditor');
    host.$('#editorError')?.remove(); pending.add(scope); form.setAttribute('aria-busy', 'true'); button.disabled = true;
    try {await scope.handler(new FormData(form))}
    catch (error) {
      if (!current(scope)) return;
      const message = host.el('p', 'notice-box form-error', error.message || '保存未完成，请重试');
      message.id = 'editorError'; message.setAttribute('role', 'alert'); message.tabIndex = -1;
      form.insertBefore(message, form.querySelector('.modal-actions')); message.focus();
    } finally {
      pending.delete(scope);
      if (context === scope) {form.setAttribute('aria-busy', 'false'); button.disabled = host.workspace.busy || host.session.expired}
    }
  }
  function bind() {
    if (bound) return; bound = true;
    host.$('#editForm').onsubmit = submit;
    host.$('#closeEditor').onclick = () => host.$('#editor').close();
    host.$('#cancelEditor').onclick = () => {if (!host.workspace.busy && host.editorReturn) host.editorReturn(); else host.$('#editor').close()};
    host.$('#editor').addEventListener('cancel', event => {if (!host.workspace.busy && host.editorReturn) {event.preventDefault(); host.editorReturn()}});
  }
  return {openEditor, field, bind, guard};
}
