// Lightweight confirmation surface for pages that do not mount the workbench React tree.
export function createConfirmSheet(document) {
  let dismiss;
  return function confirmSheet({title, message, confirmLabel = '确认'}) {
    dismiss?.(false);
    return new Promise(resolve => {
      const focused = document.activeElement;
      const dialog = document.createElement('dialog'); dialog.className = 'workbench-dialog';
      const heading = document.createElement('h2'); heading.id = 'confirmSheetTitle'; heading.textContent = title;
      dialog.setAttribute('aria-labelledby', heading.id);
      const head = document.createElement('div'); head.className = 'dialog-head'; head.append(heading);
      const text = document.createElement('p'); text.id = 'confirmSheetMessage'; text.textContent = message;
      dialog.setAttribute('aria-describedby', text.id);
      const form = document.createElement('form'), actions = document.createElement('div'); actions.className = 'dialog-actions';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'outline'; cancel.textContent = '取消';
      const submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'primary'; submit.textContent = confirmLabel;
      let settled = false;
      const done = accepted => {
        if (settled) return;
        settled = true; dismiss = undefined; dialog.close(); dialog.remove();
        if (focused?.isConnected) focused.focus();
        resolve(accepted);
      };
      dismiss = done;
      cancel.onclick = () => done(false);
      form.onsubmit = event => {event.preventDefault(); done(true)};
      dialog.addEventListener('cancel', event => {event.preventDefault(); done(false)});
      dialog.addEventListener('close', () => done(false));
      actions.append(cancel, submit); form.append(head, text, actions); dialog.append(form);
      document.body.append(dialog); dialog.showModal(); cancel.focus();
    });
  };
}
