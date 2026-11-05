// The web build manages a separate browser window via about:blank. Desktop
// never gives remote content a privileged Electron window. Send the final URL
// through the authenticated local API and let the main process ask the user.
(() => {
  'use strict';
  if (window.knowhowDesktopBrowserReady) return;
  window.knowhowDesktopBrowserReady = true;
  const states = new Map();
  const status = () => states.get(window.webTarget?.()?.url);
  const rerender = url => { if (document.body.dataset.view === 'web' && window.webTarget?.()?.url === url) window.render?.(); };
  window.webWindowOpen = () => false; // System-browser windows cannot be observed or focused reliably.
  window.webWindowStatus = () => ({
    pending: '等待确认是否在系统浏览器打开。',
    opened: '已交给系统浏览器打开；此处无法判断该窗口是否仍然打开。',
    cancelled: '已取消打开。你可以再次选择在系统浏览器打开。',
    busy: '另一个链接正在等待确认，请先处理该确认。',
    failed: '未能交给系统浏览器打开，请重试。',
  }[status()] || '该网页将在系统浏览器中打开，请确认目标地址。');
  window.showWebPage = (value, quiet = false) => {
    let url;
    try { url = window.webReaderURL(value); }
    catch (error) { if (!quiet) window.notify?.(error.message, true); return false; }
    if (states.get(url) === 'pending') return true;
    states.set(url, 'pending');
    // Bound bookkeeping without changing the upstream browser navigation state.
    if (states.size > 100) states.delete(states.keys().next().value);
    void fetch('/api/desktop/open-external', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({url})})
      .then(async response => { if (!response.ok) throw Error('open failed'); return response.json(); })
      .then(result => { states.set(url, result.opened === true ? 'opened' : ['cancelled', 'busy'].includes(result.reason) ? result.reason : 'failed'); rerender(url); })
      .catch(() => { states.set(url, 'failed'); rerender(url); });
    return true; // Queued for confirmation, not a claim that the page has loaded.
  };
})();
