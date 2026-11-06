// Loaded after the unchanged web app. Fulltext is persisted through the local
// server and uses the existing attachment reader, never a remote browser cookie.
(() => {
  'use strict';
  if (window.knowhowDesktopFulltextReady) return;
  window.knowhowDesktopFulltextReady = true;
  let pending = null;
  const eligible = item => item && !item.deletedAt && ['doi', 'pmid', 'pmcid', 'arxiv'].some(key => item[key]);
  const progress = document.createElement('div');
  progress.id = 'desktopFulltextProgress';
  progress.setAttribute('role', 'status');
  progress.setAttribute('aria-live', 'polite');
  Object.assign(progress.style, {position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)', zIndex: '2000', padding: '12px 18px', borderRadius: '12px', background: 'var(--panel, #fff)', color: 'var(--text, #222)', boxShadow: '0 4px 24px #0003', display: 'flex', alignItems: 'center', gap: '16px'});
  const message = document.createElement('span'), cancel = document.createElement('button');
  cancel.type = 'button'; cancel.className = 'outline'; cancel.textContent = '取消下载';
  progress.append(message, cancel);
  progress.hidden = true;
  // A display style otherwise overrides the browser's hidden attribute.
  progress.style.display = 'none';
  document.body.append(progress);
  cancel.addEventListener('click', async () => {
    const job = pending;
    if (!job || job.cancelling) return;
    job.cancelling = true; cancel.disabled = true; message.textContent = '正在取消全文下载…';
    try {
      const result = await api('/api/desktop/fulltext/cancel', {method: 'POST', body: JSON.stringify({itemId: job.itemId, requestId: job.requestId})});
      if (pending !== job) return;
      message.textContent = result.cancelled ? '正在取消全文下载…' : '下载正在完成，请稍候…';
    } catch {
      if (pending !== job) return;
      job.cancelling = false; cancel.disabled = false;
      message.textContent = '取消请求未确认，请重试或等待下载结果';
    }
  });
  window.attachIdentifierPdf = async (candidate, itemId, expectedOwner = sessionUser?.id) => {
    if (pending || busy || sessionExpired || !state || sessionUser?.id !== expectedOwner) return;
    if (!eligible(candidate)) return;
    const payload = Object.fromEntries(['doi', 'pmid', 'pmcid', 'arxiv', 'title'].map(key => [key, candidate[key] || '']));
    const job = {itemId, requestId: crypto.randomUUID(), cancelling: false};
    pending = job; lock(true);
    progress.hidden = false; progress.style.display = 'flex';
    message.textContent = '正在下载开放获取 PDF，完成后保存到本机…'; cancel.disabled = false;
    try {
      const result = await api('/api/identifiers/attach', {method: 'POST', body: JSON.stringify({itemId, requestId: job.requestId, candidate: payload})});
      if (sessionExpired || sessionUser?.id !== expectedOwner) return;
      if (!result.attached) { notify(result.reason || '没有找到可公开下载的 PDF'); return; }
      if (!result.state || !Number.isInteger(result.revision) || !result.attachment?.id) throw Error('下载响应不完整，请刷新核实');
      // Read back the committed record before replacing visible state. This
      // also picks up edits from another window during network I/O.
      const latest = await api('/api/state');
      if (sessionExpired || sessionUser?.id !== expectedOwner) return;
      if (!latest.state || !Number.isInteger(latest.revision) || latest.revision < result.revision) throw Error('下载已提交，但读回尚未确认，请刷新核实');
      state = latest.state; revision = latest.revision;
      render();
      notify(result.existing ? '此 PDF 已在本机附件中，可点击“预览”打开' : '全文已保存到本机附件，可点击“预览”打开');
    } catch (error) { notify('全文下载未完成：' + error.message, true); }
    finally {
      if (pending === job) { pending = null; progress.hidden = true; progress.style.display = 'none'; lock(false); refresh(); }
    }
  };
  function refresh() {
    if (!window.document) return;
    const section = document.querySelector('#libraryAttachmentSection');
    if (!section || section.querySelector('#desktopDownloadFulltext') || typeof state === 'undefined') return;
    const item = state?.items?.find(value => value.id === selected);
    if (!eligible(item)) return;
    const button = document.createElement('button');
    button.id = 'desktopDownloadFulltext'; button.type = 'button'; button.className = 'outline';
    button.textContent = '下载开放获取全文';
    button.title = '只获取公开可下载的 PDF，保存为本机附件；不使用浏览器登录或绕过付费墙';
    button.disabled = Boolean(busy || pending);
    button.addEventListener('click', async () => {
      if (busy || pending) return;
      if (libraryDrafts.get(item.id)?.dirty && !await saveLibraryDraft(item.id)) return;
      const saved = state.items.find(value => value.id === item.id);
      if (saved) await window.attachIdentifierPdf(saved, item.id);
    });
    section.append(button);
  }
  const observer = new MutationObserver(refresh);
  observer.observe(document.body, {childList: true, subtree: true});
  window.addEventListener('unload', () => observer.disconnect(), {once: true});
  refresh();
})();
