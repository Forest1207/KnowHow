// Desktop-only controls for the isolated native WebContentsView. Remote pages
// never enter the app DOM, an iframe, or the app's authenticated session.
(() => {
  'use strict';
  if (window.knowhowDesktopBrowserReady) return;
  window.knowhowDesktopBrowserReady = true;
  const endpoint = '/api/desktop/browser';
  const emptyState = () => ({url: '', title: '', loading: false, canGoBack: false, canGoForward: false, error: null, visible: false, download: null});
  let browser = emptyState(), epoch = 0, sessionOpen = false, stopped = false, externalStatus = '', connectionError = '';
  let shell = null, viewport = null, address = null, addressDirty = false;
  let disposed = false, commandQueue = Promise.resolve(), pendingCommands = 0;
  let pollTimer = null, pollRequest = null, frame = null, layoutRunning = false;
  let desiredLayout = null, sentLayout = '', layoutGeneration = 0, requestSequence = 0, appliedSequence = 0;
  const activeRequests = new Set();
  const create = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const setText = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };
  const setDisabled = (id, disabled) => {
    const node = shell?.querySelector('#' + id);
    if (!node) return;
    if (node.disabled !== disabled) node.disabled = disabled;
    // The upstream lock() respects this flag when finishing unrelated work.
    if (node.dataset.uiDisabled !== String(disabled)) node.dataset.uiDisabled = String(disabled);
  };
  const allowed = () => !disposed && !(typeof sessionExpired !== 'undefined' && sessionExpired) && !(typeof busy !== 'undefined' && busy);
  const isWebView = () => !disposed && document.body.dataset.view === 'web' && shell?.isConnected;
  // A first navigation can divert directly to PDF and restore the blank URL
  // before download events arrive. Keep that session observable until Close.
  const shouldPoll = () => isWebView() && sessionOpen && !document.hidden;
  const errorText = error => typeof error === 'string' ? error : String(error?.message || error?.description || '网页加载失败，请重试或检查网络。');
  const loadCancelled = () => !!browser.error && (browser.error.code === -3 || /ERR_ABORTED/.test(errorText(browser.error)));
  const loadFailed = () => !!browser.error && !loadCancelled();

  async function request(payload) {
    const controller = new AbortController();
    activeRequests.add(controller);
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(endpoint, {
        method: payload ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: {'content-type': 'application/json'},
        ...(payload ? {body: JSON.stringify(payload)} : {}), signal: controller.signal
      });
      const result = await response.json();
      if (!response.ok) throw Error(result?.error?.message || result?.error || '本地浏览器服务暂不可用，请重试。');
      return result;
    } finally { window.clearTimeout(timeout); activeRequests.delete(controller); }
  }
  function applyState(result, generation, sequence) {
    // Responses from before Close or a newer command cannot resurrect a page.
    if (disposed || generation !== epoch || sequence < appliedSequence || !result || typeof result.url !== 'string') return;
    appliedSequence = sequence;
    browser = {...emptyState(), ...result}; connectionError = '';
    if (browser.loading) stopped = false;
    // Native navigation, Stop or a PDF diversion may invalidate its address
    // acknowledgement without changing the final URL or geometry. A fresh
    // accepted state must therefore replay layout after updating the input.
    ++layoutGeneration;
    updateControls(); scheduleLayout();
  }
  function stopPolling() { window.clearTimeout(pollTimer); pollTimer = null; }
  function schedulePoll(delay = 1200) {
    stopPolling();
    if (shouldPoll() && !pollRequest) pollTimer = window.setTimeout(poll, delay);
  }
  async function poll() {
    pollTimer = null;
    if (!shouldPoll() || pollRequest) return;
    if (pendingCommands) { schedulePoll(); return; }
    const generation = epoch, sequence = ++requestSequence;
    pollRequest = request();
    try { applyState(await pollRequest, generation, sequence); }
    catch {
      if (!disposed && generation === epoch) {
        connectionError = '无法连接本地浏览器服务，请重新加载重试。';
        updateControls(); scheduleLayout();
      }
    } finally { pollRequest = null; schedulePoll(browser.loading ? 700 : connectionError ? 3000 : 1500); }
  }
  function command(action, extra = {}) {
    if (disposed) return Promise.resolve();
    const generation = ++epoch;
    ++pendingCommands; stopPolling();
    // Commands are ordered, but native Navigate must return without waiting
    // for the remote page to finish, keeping Stop/Close/new addresses usable.
    commandQueue = commandQueue.catch(() => {}).then(async () => {
      if (disposed) return;
      const sequence = ++requestSequence;
      try {
        const result = await request({action, ...extra});
        applyState(result, generation, sequence); scheduleLayout();
      } catch (error) {
        if (!disposed && generation === epoch) {
          connectionError = error.message || '本地浏览器操作未完成，请重试。';
          browser.loading = false; updateControls(); scheduleLayout();
        }
      }
    }).finally(() => { --pendingCommands; schedulePoll(0); });
    return commandQueue;
  }
  function isDisplayed(element) {
    if (!element?.isConnected || element.closest('[hidden]')) return false;
    for (let parent = element; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DIALOG' && !parent.open) return false;
      const style = window.getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  }
  function overlayOpen() {
    // Native views paint above HTML: hide them for app overlays and toasts.
    const selectors = 'dialog[open], details[open], [role="menu"], [aria-modal="true"], .collection-context, .note-context-menu, .research-menu, .feedback-toast:not([hidden])';
    if ([...document.querySelectorAll(selectors)].some(isDisplayed)) return true;
    try { return [...document.querySelectorAll(':popover-open')].some(isDisplayed); } catch { return false; }
  }
  function measureLayout() {
    let bounds = {x: 0, y: 0, width: 0, height: 0};
    const displayedURL = address?.isConnected ? address.value : '';
    let visible = !!(isWebView() && browser.url && displayedURL === browser.url && !document.hidden && !loadFailed() && !connectionError && !overlayOpen());
    if (visible && viewport) {
      const rect = viewport.getBoundingClientRect();
      // Report viewport CSS coordinates. Main applies app zoom to obtain DIP;
      // devicePixelRatio must never be applied here, including HiDPI screens.
      const x = Math.max(0, Math.ceil(rect.left)), y = Math.max(0, Math.ceil(rect.top));
      const right = Math.min(window.innerWidth, Math.floor(rect.right));
      const bottom = Math.min(window.innerHeight, Math.floor(rect.bottom));
      bounds = {x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y)};
      visible = bounds.width > 0 && bounds.height > 0 && isDisplayed(viewport);
    }
    return {action: 'layout', bounds, visible, displayedURL};
  }
  async function sendLayout() {
    if (layoutRunning || disposed) return;
    layoutRunning = true;
    try {
      while (!disposed && desiredLayout && `${layoutGeneration}:${JSON.stringify(desiredLayout)}` !== sentLayout) {
        const layout = desiredLayout, encoded = `${layoutGeneration}:${JSON.stringify(layout)}`;
        // Layout responses may contain an old URL: never apply them as state.
        try { await request(layout); sentLayout = encoded; }
        catch { break; } // Retry on a later event/poll, not in a failure loop.
      }
    } finally { layoutRunning = false; }
  }
  function reconcile() {
    frame = null;
    if (disposed) return;
    desiredLayout = measureLayout(); void sendLayout();
    if (!shouldPoll()) stopPolling();
    else if (!pollTimer && !pollRequest && !pendingCommands) schedulePoll(0);
  }
  function scheduleLayout() { if (!disposed && frame === null) frame = window.requestAnimationFrame(reconcile); }
  function downloadText() {
    const item = browser.download;
    if (!item) return '';
    const filename = item.filename ? `：${item.filename}` : '';
    const progress = item.totalBytes > 0 ? `（${Math.min(100, Math.round((item.receivedBytes || 0) / item.totalBytes * 100))}%）` : '';
    return ({starting: '正在准备 PDF 下载…', awaiting_confirmation: 'PDF 下载等待确认', downloading: '正在下载 PDF' + progress,
      choosing_location: 'PDF 已验证，请选择保存位置', saved: 'PDF 已保存到所选位置',
      cancelled: '已取消 PDF 下载或保存', failed: 'PDF 下载失败'}[item.status] || 'PDF 下载状态待确认')
      + filename + (item.status === 'failed' && item.error ? `。${errorText(item.error)}` : '');
  }
  function statusText() {
    if (connectionError) return connectionError;
    if (loadFailed()) return '网页加载失败：' + errorText(browser.error);
    if (externalStatus) return externalStatus;
    if (downloadText()) return downloadText();
    if (browser.loading) return '正在加载网页…';
    if (stopped || loadCancelled()) return '已停止加载。可重新加载网页。';
    return browser.url ? browser.title || '网页已打开' : '输入网址后按回车，在应用内打开网页。';
  }
  function updateControls() {
    if (disposed || !shell?.isConnected) return;
    if (address && !addressDirty && address.value !== browser.url) address.value = browser.url;
    const hasURL = !!browser.url;
    setDisabled('webBack', !browser.canGoBack); setDisabled('webForward', !browser.canGoForward);
    for (const id of ['webReload', 'webPopout', 'webMenuReload', 'webCopy', 'webMenuPopout']) setDisabled(id, !hasURL);
    setDisabled('webClose', !sessionOpen);
    setDisabled('webCancelDownload', browser.download?.status !== 'downloading');
    const reload = shell.querySelector('#webReload'), label = browser.loading ? '停止加载' : '重新加载';
    if (reload?.getAttribute('aria-label') !== label) {
      reload.setAttribute('aria-label', label); reload.title = label;
      reload.innerHTML = browser.loading ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h12v12H6z"/></svg>' : iconMarkup.reload;
    }
    setText(shell.querySelector('#webPopupStatus'), statusText());
    const blank = shell.querySelector('.desktop-browser-empty');
    setText(blank?.querySelector('p'), !hasURL ? '输入网址后按回车打开网页' : loadFailed() || connectionError ? statusText() : browser.loading ? '正在打开…' : '网页显示区域');
    const retry = blank?.querySelector('button'), hidden = !(hasURL && (loadFailed() || connectionError));
    if (retry && retry.hidden !== hidden) retry.hidden = hidden;
  }
  const iconMarkup = typeof icons === 'object' ? icons : {back: '‹', forward: '›', reload: '↻', popout: '↗', more: '⋯'};
  function iconButton(icon, label, id, action) {
    const button = create('button', 'web-icon');
    button.type = 'button'; button.id = id; button.title = label;
    button.setAttribute('aria-label', label); button.innerHTML = icon; button.addEventListener('click', action);
    return button;
  }
  window.webTarget = () => browser.url ? {url: browser.url, title: browser.title, mode: 'native'} : null;
  window.webCanGoBack = () => !!browser.canGoBack;
  window.webCanGoForward = () => !!browser.canGoForward;
  window.webWindowOpen = () => !!browser.url && !disposed;
  window.webWindowStatus = statusText;
  window.openWebAddress = value => {
    if (!allowed()) return false;
    let url;
    try { url = window.webReaderURL(value); }
    catch (error) { window.notify?.(error.message, true); return false; }
    browser = {...browser, url, title: '', loading: true, error: null, download: null};
    sessionOpen = true;
    stopped = false; externalStatus = ''; connectionError = ''; addressDirty = false;
    if (address) address.value = url;
    // Retain the original app route/render pipeline; replace only its browser.
    if (typeof view !== 'undefined') view = 'web';
    if (document.body.dataset.view !== 'web' || !shell?.isConnected) window.render?.();
    updateControls(); scheduleLayout(); void command('navigate', {url}); return true;
  };
  window.showWebPage = window.openWebAddress;
  window.clearWebReader = () => {
    if (disposed) return;
    browser = emptyState(); sessionOpen = false; stopped = false; externalStatus = ''; connectionError = ''; addressDirty = false;
    if (address) address.value = '';
    stopPolling(); updateControls(); scheduleLayout(); void command('clear');
  };
  window.stepWebAddress = delta => {
    if (!allowed() || ![-1, 1].includes(delta) || !(delta < 0 ? browser.canGoBack : browser.canGoForward)) return;
    addressDirty = false; stopped = false; externalStatus = ''; connectionError = '';
    void command(delta < 0 ? 'back' : 'forward');
  };
  window.reloadWebAddress = () => {
    if (!allowed() || !browser.url) return;
    stopped = false; externalStatus = ''; connectionError = ''; void command('reload');
  };
  window.stopWebAddress = () => {
    if (!allowed() || !browser.url) return;
    stopped = true; browser.loading = false; updateControls(); void command('stop');
  };
  window.cancelWebDownload = () => {
    if (!allowed() || browser.download?.status !== 'downloading') return;
    externalStatus = ''; void command('cancel-download');
  };
  window.focusWebWindow = () => {
    if (!allowed() || !browser.url) return;
    viewport?.scrollIntoView?.({block: 'nearest'}); scheduleLayout(); void command('focus');
  };
  window.copyWebAddress = () => {
    if (!browser.url) return;
    if (!navigator.clipboard) { window.notify?.('无法复制网址', true); return; }
    void navigator.clipboard.writeText(browser.url).then(() => window.notify?.('已复制网址'), () => window.notify?.('无法复制网址', true));
  };
  let externalPending = false;
  window.popoutWebAddress = async () => {
    if (!allowed() || !browser.url || externalPending) return;
    const url = browser.url, generation = epoch;
    externalPending = true; externalStatus = '等待确认是否在系统浏览器打开。'; updateControls();
    try {
      const response = await fetch('/api/desktop/open-external', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({url})});
      if (!response.ok) throw Error('external browser unavailable');
      const result = await response.json();
      if (generation === epoch && !disposed) externalStatus = result.opened === true ? '已交给系统浏览器打开；应用内网页仍保留。' : result.reason === 'cancelled' ? '已取消在系统浏览器打开。' : result.reason === 'busy' ? '另一个链接正在等待确认。' : '未能交给系统浏览器打开，请重试。';
    } catch { if (generation === epoch && !disposed) externalStatus = '未能交给系统浏览器打开，请重试。'; }
    finally { externalPending = false; updateControls(); }
  };
  window.webReader = parent => {
    if (disposed) return;
    if (viewport) resizeObserver?.unobserve?.(viewport);
    shell = create('div', 'web-shell desktop-browser-shell');
    const form = create('form', 'web-toolbar'), controls = create('div', 'web-controls');
    address = create('input'); address.id = 'webAddress'; address.type = 'text'; address.inputMode = 'url';
    address.placeholder = '输入网址，如 example.com'; address.value = browser.url; address.autocomplete = 'off';
    address.spellcheck = false; address.enterKeyHint = 'go'; address.setAttribute('aria-label', '要打开的 HTTPS 地址'); addressDirty = false;
    address.addEventListener('input', () => { addressDirty = true; scheduleLayout(); });
    address.addEventListener('blur', () => { updateControls(); scheduleLayout(); });
    address.addEventListener('keydown', event => { if (event.key === 'Escape') { addressDirty = false; address.value = browser.url; address.blur(); scheduleLayout(); } });
    controls.append(iconButton(iconMarkup.back, '后退', 'webBack', () => window.stepWebAddress(-1)), iconButton(iconMarkup.forward, '前进', 'webForward', () => window.stepWebAddress(1)), iconButton(iconMarkup.reload, '重新加载', 'webReload', () => browser.loading ? window.stopWebAddress() : window.reloadWebAddress()));
    const menu = create('details', 'web-menu'), summary = create('summary', 'web-icon');
    summary.innerHTML = iconMarkup.more; summary.title = '更多操作'; summary.setAttribute('aria-label', '更多操作');
    const list = create('div', 'web-menu-list');
    for (const [label, id, action] of [['重新加载', 'webMenuReload', window.reloadWebAddress], ['复制 URL', 'webCopy', window.copyWebAddress], ['在系统浏览器打开', 'webMenuPopout', window.popoutWebAddress], ['取消 PDF 下载', 'webCancelDownload', window.cancelWebDownload], ['关闭网页', 'webClose', window.clearWebReader]]) {
      const button = create('button', 'text-btn', label); button.type = 'button'; button.id = id;
      button.addEventListener('click', () => { menu.open = false; action(); scheduleLayout(); }); list.append(button);
    }
    menu.append(summary, list);
    form.append(controls, address, iconButton(iconMarkup.popout, '在系统浏览器打开', 'webPopout', window.popoutWebAddress), menu);
    form.addEventListener('submit', event => { event.preventDefault(); window.openWebAddress(address.value); });
    viewport = create('div', 'desktop-browser-viewport'); viewport.id = 'desktopBrowserViewport'; viewport.setAttribute('aria-label', '应用内网页');
    const blank = create('div', 'web-empty desktop-browser-empty'), retry = create('button', 'outline', '重试'); retry.type = 'button'; retry.hidden = true;
    retry.addEventListener('click', window.reloadWebAddress); blank.append(create('p'), retry); viewport.append(blank);
    const status = create('p', 'desktop-browser-status'); status.id = 'webPopupStatus'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const note = create('p', 'desktop-browser-note', '网站登录、机构订阅与付费限制仍适用。仅保存你有权下载的 PDF；下载需确认并选择本地保存位置。');
    shell.append(form, viewport, status, note); parent.append(shell);
    resizeObserver?.observe(viewport); updateControls(); scheduleLayout(); schedulePoll(0);
  };
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleLayout) : null;
  resizeObserver?.observe(document.body);
  const mutationObserver = new MutationObserver(scheduleLayout);
  mutationObserver.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['data-view', 'open', 'hidden', 'class', 'style', 'aria-expanded']});
  window.addEventListener('resize', scheduleLayout);
  window.addEventListener('scroll', scheduleLayout, true);
  document.addEventListener('visibilitychange', reconcile);
  document.addEventListener('toggle', scheduleLayout, true);
  window.addEventListener('pagehide', () => {
    disposed = true; ++epoch; stopPolling();
    if (frame !== null) window.cancelAnimationFrame(frame);
    frame = null; mutationObserver.disconnect(); resizeObserver?.disconnect();
    for (const controller of activeRequests) controller.abort();
    window.removeEventListener('resize', scheduleLayout);
    window.removeEventListener('scroll', scheduleLayout, true);
    document.removeEventListener('visibilitychange', reconcile);
    document.removeEventListener('toggle', scheduleLayout, true);
    // Main also tears down the owner view. Best effort for renderer navigation.
    void fetch(endpoint, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({action: 'clear'}), keepalive: true}).catch(() => {});
  }, {once: true});
  // Replace a browser surface rendered before this adapter loaded only once.
  // Status polling never rerenders the page or destroys a typed address.
  if (document.body.dataset.view === 'web') window.render?.();
})();
