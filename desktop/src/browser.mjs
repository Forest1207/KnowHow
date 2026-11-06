// Remote pages live in a separate sandboxed Chromium session. No local capability,
// preload, certificate override, frame-policy rewrite, or Node bridge is exposed.
import {mkdtemp, mkdir, lstat, open, rm} from 'node:fs/promises';
import {copyFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {publicTarget} from './network.mjs';
import {createBrowserProxy} from './browser-proxy.mjs';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
const USER_CANCELLED = Symbol('cancelled');
const safeURL = input => { if (typeof input !== 'string' || input.length > 4096) return null; try { return publicTarget(input).url.href; } catch { return null; } };
const isPDF = (mime, name) => /^application\/pdf$/i.test(mime) || /^application\/octet-stream$/i.test(mime) && /\.pdf$/i.test(name);
const header = (headers, name) => Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1];
const scalar = value => Array.isArray(value) ? value[0] || '' : String(value || '');
export function pdfFilename(input) {
  let name = String(input || 'document.pdf').split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/[. ]+$/g, '').slice(0, 160);
  if (!name || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name)) name = 'document.pdf';
  if (!/\.pdf$/i.test(name)) name += '.pdf';
  return name;
}
const defer = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return {promise, resolve}; };

export async function createEmbeddedBrowser({window, partition = 'persist:knowhow-browser', WebContentsView, dialog, tempDir = tmpdir(), createProxy = createBrowserProxy, downloadStartTimeoutMs = 30_000} = {}) {
  if (!window || !WebContentsView || !/^persist:[a-z0-9_-]+$/i.test(partition)) throw new TypeError('需要独立的持久化浏览器分区');
  let proxy, view, web, session, downloadDir, closed = false, closePromise;
  let generation = 0, clearing = false, desiredURL = '', requestedVisible = false, modalDepth = 0, bounds = null, activeDownload = null, pendingDownload = null;
  const jobs = new Set(), listeners = [], cleanupTasks = new Set(), abandonedStarts = new Set();
  const state = {url: '', title: '', loading: false, canGoBack: false, canGoForward: false, error: '', visible: false, download: null};
  let intentionalPDF = null, committedURL = '', committedTitle = '', acknowledgedURL = null;
  const alive = () => !closed && !window.isDestroyed?.() && web && !web.isDestroyed?.();
  const listen = (target, event, callback) => { target.on(event, callback); listeners.push([target, event, callback]); };
  const track = promise => { cleanupTasks.add(promise); promise.finally(() => cleanupTasks.delete(promise)).catch(() => {}); return promise; };
  function syncVisibility() {
    const currentURL = alive() ? web.getURL() : '';
    const displaysCommittedPage = acknowledgedURL === state.url && state.url === committedURL && (currentURL === committedURL || !committedURL && currentURL === 'about:blank');
    const visible = Boolean(alive() && requestedVisible && displaysCommittedPage && !clearing && !modalDepth && bounds?.width > 0 && bounds?.height > 0);
    state.visible = visible;
    if (web && !web.isDestroyed?.()) { try { view.setVisible(visible); } catch {} }
  }
  function layout(input) {
    requestedVisible = input.visible === true;
    // The renderer acknowledges its actual address field, not just a pending
    // server snapshot. Missing/stale acknowledgements must keep native UI hidden.
    acknowledgedURL = typeof input.displayedURL === 'string' ? input.displayedURL : null;
    const b = input.bounds;
    if (!b || !['x','y','width','height'].every(key => Number.isFinite(b[key]))) { bounds = null; syncVisibility(); return; }
    // Renderer bounds are CSS pixels; WebContentsView uses DIPs, not physical pixels.
    const zoom = window.webContents.getZoomFactor();
    const size = window.getContentSize();
    const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    const left = Math.max(0, Math.min(size[0], Math.floor(b.x * scale)));
    const top = Math.max(80, Math.min(size[1], Math.floor(b.y * scale)));
    const right = Math.max(left, Math.min(size[0], Math.ceil((b.x + Math.max(0, b.width)) * scale)));
    const bottom = Math.max(top, Math.min(size[1], Math.ceil((b.y + Math.max(0, b.height)) * scale)));
    bounds = {x: left, y: top, width: right - left, height: bottom - top};
    if (alive()) view.setBounds(bounds);
    syncVisibility();
  }
  function history() {
    if (!alive() || clearing) { state.canGoBack = false; state.canGoForward = false; return; }
    state.canGoBack = Boolean(web.navigationHistory.canGoBack());
    state.canGoForward = Boolean(web.navigationHistory.canGoForward());
  }
  function snapshot() {
    if (alive()) history(); else state.visible = false;
    return {...state, download: state.download ? {...state.download} : null};
  }
  function restoreCommittedPage() {
    // A cancelled navigation or a download does not replace the document. Never
    // label the still-displayed HTML with the requested PDF/next page's origin.
    acknowledgedURL = null;
    state.url = committedURL; state.title = committedTitle; state.loading = false;
    history(); syncVisibility();
  }
  function navigationError(error, token) {
    if (!alive() || token !== generation || clearing || error?.code === 'ERR_ABORTED' || error?.errno === -3 || intentionalPDF?.generation === token) return;
    state.loading = false; state.error = '网页加载失败，请尝试用系统浏览器打开。';
  }
  function navigate(input) {
    const url = safeURL(input);
    if (!url) throw new TypeError('只允许使用 443 端口的公网 HTTPS 地址');
    const token = ++generation; abandonedStarts.delete(url);
    clearing = false; desiredURL = url; intentionalPDF = null; acknowledgedURL = null;
    state.url = url; state.title = ''; state.error = ''; state.loading = true; syncVisibility();
    try { Promise.resolve(web.loadURL(url)).catch(error => navigationError(error, token)); }
    catch (error) { navigationError(error, token); }
  }
  function endPendingDownload(status, error = '') {
    const pending = pendingDownload;
    if (!pending) return;
    clearTimeout(pending.timer); pendingDownload = null;
    if (status) {
      abandonedStarts.add(pending.url);
      if (abandonedStarts.size > 16) abandonedStarts.delete(abandonedStarts.values().next().value);
      if (state.download?.id === pending.id) state.download = {...state.download, status, error};
    }
  }
  function beginPendingDownload(url) {
    let filename = 'document.pdf';
    try { filename = pdfFilename(decodeURIComponent(new URL(url).pathname.split('/').pop())); } catch {}
    const pending = {id: randomUUID(), url};
    state.download = {id: pending.id, filename, source: new URL(url).hostname, status: 'starting', receivedBytes: 0, totalBytes: 0, error: ''};
    pendingDownload = pending;
    const timeout = Number.isFinite(downloadStartTimeoutMs) && downloadStartTimeoutMs > 0 ? downloadStartTimeoutMs : 30_000;
    pending.timer = setTimeout(() => {
      if (pendingDownload === pending) endPendingDownload('failed', 'PDF 下载未能开始，请重试。');
    }, timeout);
    pending.timer.unref?.();
  }
  function recordDownload(job, status, message = '') {
    if (activeDownload !== job) return;
    try { job.receivedBytes = Math.max(0, job.item.getReceivedBytes() || 0); job.totalBytes = Math.max(0, job.item.getTotalBytes() || 0); } catch {}
    state.download = {id: job.id, filename: job.filename, source: new URL(job.url).hostname, status, receivedBytes: job.receivedBytes || 0, totalBytes: job.totalBytes || 0, error: message};
  }
  function finish(job, status, message = '') {
    if (job.finalPromise) return job.finalPromise;
    job.terminal = true; job.confirm.resolve(false); job.cancelled.resolve(USER_CANCELLED);
    recordDownload(job, status, message);
    // A terminal job is no longer active. Its private staging cleanup remains
    // tracked independently, so immediate Retry is not rejected by slow disk I/O.
    if (activeDownload === job) activeDownload = null;
    job.item.removeListener('updated', job.onUpdated); job.item.removeListener('done', job.onDone);
    job.finalPromise = track((async () => {
      try { await rm(job.directory, {recursive: true, force: true, maxRetries: 10, retryDelay: 50}); }
      finally { jobs.delete(job); }
    })());
    return job.finalPromise;
  }
  function cancelDownload(job, failed = '') {
    if (!job || job.terminal) return;
    job.cancelReason = failed || 'cancelled';
    job.confirm.resolve(false); job.cancelled.resolve(USER_CANCELLED);
    try { job.item.cancel(); } catch {}
    void finish(job, failed ? 'failed' : 'cancelled', failed).catch(() => {});
  }
  async function nativeDialog(job, method, options) {
    if (!alive() || job.terminal) return USER_CANCELLED;
    modalDepth++; syncVisibility();
    try { return await Promise.race([Promise.resolve(dialog[method](window, options)), job.cancelled.promise]); }
    finally { modalDepth--; syncVisibility(); }
  }
  async function completeDownload(job, status) {
    if (job.terminal) return;
    if (job.cancelReason) return finish(job, job.cancelReason === 'cancelled' ? 'cancelled' : 'failed', job.cancelReason === 'cancelled' ? '' : job.cancelReason);
    if (status !== 'completed') return finish(job, status === 'cancelled' ? 'cancelled' : 'failed', status === 'cancelled' ? '' : '下载已中断，请重试。');
    if (!await job.confirm.promise || job.terminal || !alive()) return;
    const stats = await lstat(job.path);
    if (!stats.isFile() || stats.size < 5 || stats.size > MAX_PDF_BYTES) return finish(job, 'failed', 'PDF 文件为空或超过 20 MiB 上限。');
    const file = await open(job.path, 'r');
    let magic;
    try { const buffer = Buffer.alloc(5); await file.read(buffer, 0, 5, 0); magic = buffer.toString('ascii'); }
    finally { await file.close(); }
    if (job.terminal || !alive()) return;
    if (magic !== '%PDF-') return finish(job, 'failed', '下载的文件不是有效的 PDF。');
    recordDownload(job, 'choosing_location');
    const selected = await nativeDialog(job, 'showSaveDialog', {title: '保存 PDF', defaultPath: job.filename, filters: [{name: 'PDF 文档', extensions: ['pdf']}], properties: ['showOverwriteConfirmation']});
    if (job.terminal || !alive()) return;
    if (selected === USER_CANCELLED || selected.canceled || !selected.filePath) return finish(job, 'cancelled');
    if (!/\.pdf$/i.test(selected.filePath)) return finish(job, 'failed', '请选择以 .pdf 结尾的文件名，文件尚未保存。');
    const destination = selected.filePath;
    // The bounded local copy is synchronous so Cancel cannot race a successful save.
    copyFileSync(job.path, destination);
    return finish(job, 'saved');
  }
  function willDownload(event, item, source) {
    const reject = message => { event.preventDefault(); try { item.cancel(); } catch {} if (!activeDownload && message) state.download = {status: 'failed', filename: pdfFilename(item.getFilename?.()), error: message, receivedBytes: 0, totalBytes: 0}; };
    if (!alive() || source !== web) return reject();
    // A second request must never replace or cancel the first request's state.
    if (activeDownload) return reject();
    const url = safeURL(item.getURL());
    const chain = item.getURLChain?.() || [item.getURL()];
    if (pendingDownload) {
      if (!chain.includes(pendingDownload.url)) return reject();
      endPendingDownload();
    } else if (chain.some(target => abandonedStarts.has(target))) return reject();
    const filename = pdfFilename(item.getFilename());
    if (!url || chain.some(value => !safeURL(value)) || !isPDF(item.getMimeType(), item.getFilename())) return reject('只能保存来自公网 HTTPS 网页的 PDF 文件。');
    if (item.getTotalBytes() > MAX_PDF_BYTES) return reject('PDF 文件超过 20 MiB 上限。');
    const directory = join(downloadDir, randomUUID());
    try { mkdirSync(directory, {mode: 0o700}); } catch { return reject('无法准备 PDF 下载。'); }
    const job = {id: randomUUID(), item, url, filename, directory, path: join(directory, 'download.pdf'), confirm: defer(), cancelled: defer(), terminal: false};
    activeDownload = job; jobs.add(job);
    job.onUpdated = (_event, status) => {
      if (job.terminal) return;
      if (item.getReceivedBytes() > MAX_PDF_BYTES || item.getTotalBytes() > MAX_PDF_BYTES) return cancelDownload(job, 'PDF 文件超过 20 MiB 上限。');
      if (status === 'interrupted') return cancelDownload(job, '下载已中断，请重试。');
      if (state.download?.status === 'downloading') recordDownload(job, 'downloading');
    };
    job.onDone = (_event, status) => { track(completeDownload(job, status).catch(() => finish(job, 'failed', 'PDF 文件保存失败。'))).catch(() => {}); };
    item.on('updated', job.onUpdated); item.once('done', job.onDone);
    try { item.setSavePath(job.path); item.pause(); }
    catch { cancelDownload(job, '无法准备 PDF 下载。'); return; }
    recordDownload(job, 'awaiting_confirmation');
    track((async () => {
      const result = await nativeDialog(job, 'showMessageBox', {type: 'question', title: '下载 PDF？', message: `是否保存 ${filename}？`, detail: `来源：${new URL(url).hostname}\n请仅保存可信来源的文件。文件大小上限为 20 MiB；保存后不会自动打开。`, buttons: ['下载', '取消'], defaultId: 1, cancelId: 1, noLink: true});
      if (job.terminal || !alive()) return;
      if (result === USER_CANCELLED || result.response !== 0) return cancelDownload(job);
      job.confirm.resolve(true); recordDownload(job, 'downloading'); item.resume();
    })().catch(() => cancelDownload(job, '无法准备 PDF 下载。'))).catch(() => {});
  }
  async function close() {
    if (closePromise) return closePromise;
    closed = true; generation++; state.visible = false; state.loading = false;
    closePromise = (async () => {
      try {
        endPendingDownload('cancelled');
        for (const job of jobs) cancelDownload(job);
        for (const [target, event, callback] of listeners) target.removeListener(event, callback);
        if (session?.webRequest) for (const hook of ['onBeforeRequest', 'onBeforeSendHeaders', 'onHeadersReceived']) { try { session.webRequest[hook](null); } catch {} }
        try { view?.setVisible(false); } catch {}
        try { if (!window.isDestroyed?.() && view) window.contentView.removeChildView(view); } catch {}
        try { if (web && !web.isDestroyed?.()) { web.stop(); web.close({waitForBeforeUnload: false}); } } catch {}
        await Promise.allSettled([...cleanupTasks]);
        if (downloadDir) await rm(downloadDir, {recursive: true, force: true, maxRetries: 10, retryDelay: 50});
      } finally { await proxy?.close(); }
    })();
    return closePromise;
  }
  try {
    proxy = await createProxy();
    if (window.isDestroyed?.()) throw new Error('浏览器所属窗口已关闭');
    await mkdir(tempDir, {recursive: true}); downloadDir = await mkdtemp(join(tempDir, 'knowhow-browser-'));
    view = new WebContentsView({webPreferences: {partition, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false, webSecurity: true, allowRunningInsecureContent: false, plugins: false, webviewTag: false, navigateOnDragDrop: false, safeDialogs: true}});
    web = view.webContents; session = web.session;
    if (session === window.webContents.session) throw new Error('浏览器不得与本地工作区共享会话');
    await session.setProxy({mode: 'fixed_servers', proxyRules: proxy.rules, proxyBypassRules: '<-loopback>'});
    await session.closeAllConnections?.();
    await session.clearAuthCache?.();
    if (window.isDestroyed?.()) throw new Error('浏览器所属窗口已关闭');
    web.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.setPermissionCheckHandler(() => false);
    session.setDevicePermissionHandler(() => false);
    session.setDisplayMediaRequestHandler((_request, callback) => callback({}));
    session.webRequest.onBeforeRequest((details, callback) => callback({cancel: !(details.url === 'about:blank' && details.resourceType === 'mainFrame') && (clearing || !safeURL(details.url))}));
    session.webRequest.onBeforeSendHeaders((details, callback) => {
      const requestHeaders = {...details.requestHeaders};
      for (const key of Object.keys(requestHeaders)) if (key.toLowerCase() === 'x-knowhow-desktop') delete requestHeaders[key];
      callback({requestHeaders});
    });
    session.webRequest.onHeadersReceived((details, callback) => {
      const mime = scalar(header(details.responseHeaders, 'content-type')).split(';')[0].trim();
      let pathname = ''; try { pathname = new URL(details.url).pathname; } catch {}
      if (details.resourceType !== 'mainFrame' || !isPDF(mime, pathname)) return callback({});
      const url = safeURL(details.url), token = generation;
      if (!url || clearing || !alive() || desiredURL && url !== desiredURL) return callback({cancel: true});
      if (intentionalPDF?.generation === token && intentionalPDF.url === url) {
        // Some Chromium versions classify downloadURL's response as mainFrame.
        // Permit exactly its one replay; never initiate another download for it.
        if (intentionalPDF.replayPending && details.id !== intentionalPDF.requestId) { intentionalPDF.replayPending = false; return callback({}); }
        return callback({cancel: true});
      }
      intentionalPDF = {generation: token, url, requestId: details.id, replayPending: false};
      restoreCommittedPage();
      callback({cancel: true});
      if (activeDownload || pendingDownload) return;
      beginPendingDownload(url);
      // downloadURL requests are not main-frame navigations. Retain Chromium's TLS,
      // cookies and proxy route; do not grant the built-in PDF extension an exception.
      queueMicrotask(() => { if (alive() && !clearing && generation === token && pendingDownload?.url === url && intentionalPDF?.url === url) { try { intentionalPDF.replayPending = true; web.downloadURL(url); } catch { endPendingDownload('failed', 'PDF 下载失败。'); } } });
    });
    const preventNavigation = (event, input) => {
      const url = typeof input === 'string' ? input : event.url || input?.url;
      if (clearing) { if (url !== 'about:blank') event.preventDefault(); return; }
      if (!safeURL(url)) { event.preventDefault(); state.error = '这里仅支持公网 HTTPS 网页，其他链接请使用系统浏览器打开。'; return; }
    };
    listen(web, 'will-navigate', (event, input) => {
      preventNavigation(event, input);
      const url = safeURL(typeof input === 'string' ? input : event.url || input?.url);
      if (url && alive() && !clearing) { generation++; abandonedStarts.delete(url); intentionalPDF = null; acknowledgedURL = null; desiredURL = url; state.url = url; state.title = ''; state.error = ''; state.loading = true; syncVisibility(); }
    });
    listen(web, 'will-frame-navigate', preventNavigation);
    listen(web, 'will-redirect', (event, input, _inPlace, mainFrame) => {
      preventNavigation(event, input);
      const url = safeURL(typeof input === 'string' ? input : event.url || input?.url);
      if (url && event.isMainFrame !== false && mainFrame !== false && !clearing) desiredURL = url;
    });
    listen(web, 'will-attach-webview', event => event.preventDefault());
    listen(web, 'select-bluetooth-device', (event, _devices, callback) => { event.preventDefault(); callback(''); });
    listen(web, 'login', (event, _details, authInfo, callback) => {
      event.preventDefault();
      if (alive() && authInfo.isProxy === true && authInfo.host === proxy.host && Number(authInfo.port) === proxy.port) callback(proxy.username ?? proxy.user, proxy.password);
      else { callback(); state.error = '此网页需要 HTTP 身份验证，请使用系统浏览器打开。'; }
    });
    web.setWindowOpenHandler(({url}) => { if (alive() && safeURL(url)) navigate(url); return {action: 'deny'}; });
    listen(web, 'did-start-loading', () => { if (alive() && !clearing) state.loading = true; });
    listen(web, 'did-stop-loading', () => { if (alive()) { state.loading = Boolean(web.isLoading?.()); history(); } });
    const didNavigate = (_event, url) => {
      if (!alive() || clearing || !safeURL(url) || web.getURL() !== url) return;
      acknowledgedURL = null;
      committedTitle = url === committedURL ? committedTitle : ''; committedURL = url;
      state.url = url; state.title = committedTitle; desiredURL = url; state.error = ''; history(); syncVisibility();
    };
    listen(web, 'did-navigate', didNavigate);
    listen(web, 'did-navigate-in-page', (event, url, mainFrame) => { if (mainFrame) didNavigate(event, url); });
    listen(web, 'page-title-updated', (_event, title) => {
      if (alive() && !clearing && web.getURL() === committedURL) { committedTitle = title; if (state.url === committedURL) state.title = title; }
    });
    listen(web, 'did-fail-load', (_event, code, _description, url, mainFrame) => {
      if (mainFrame !== false && code !== -3 && (!url || url === desiredURL)) navigationError({errno: code}, generation);
    });
    listen(web, 'render-process-gone', () => { if (alive()) { state.loading = false; state.error = '网页已停止响应，请重新加载或使用系统浏览器打开。'; } });
    listen(session, 'will-download', willDownload);
    listen(window, 'closed', () => { void close().catch(() => {}); });
    window.contentView.addChildView(view); view.setVisible(false);
    return {snapshot, close, command(input = {}) {
      if (!alive()) throw new Error('浏览器已关闭');
      switch (input.action) {
        case 'navigate': navigate(input.url); break;
        case 'back': case 'forward': {
          const previous = input.action === 'back';
          if (clearing || !(previous ? web.navigationHistory.canGoBack() : web.navigationHistory.canGoForward())) break;
          generation++; intentionalPDF = null; state.error = ''; state.loading = true; desiredURL = '';
          if (previous) web.navigationHistory.goBack(); else web.navigationHistory.goForward(); break;
        }
        case 'reload': {
          const displayedURL = safeURL(state.url);
          if (!clearing && displayedURL) {
            if (web.getURL() !== displayedURL) navigate(displayedURL);
            else { generation++; intentionalPDF = null; state.error = ''; state.loading = true; desiredURL = displayedURL; web.reload(); }
          }
          break;
        }
        case 'stop': generation++; intentionalPDF = null; endPendingDownload('cancelled'); web.stop(); restoreCommittedPage(); desiredURL = committedURL; break;
        case 'clear': {
          endPendingDownload('cancelled');
          const token = ++generation; clearing = true; desiredURL = ''; intentionalPDF = null; committedURL = ''; committedTitle = ''; acknowledgedURL = null;
          web.stop(); Object.assign(state, {url: '', title: '', loading: false, error: '', canGoBack: false, canGoForward: false}); syncVisibility();
          Promise.resolve(web.loadURL('about:blank')).then(() => {
            if (alive() && generation === token && clearing) { web.navigationHistory.clear(); clearing = false; syncVisibility(); }
          }).catch(() => {}); break;
        }
        case 'layout': layout(input); break;
        case 'focus': if (state.visible) web.focus(); break;
        case 'cancel-download': endPendingDownload('cancelled'); cancelDownload(activeDownload); break;
        default: throw new TypeError('未知的浏览器操作');
      }
      return snapshot();
    }};
  } catch (error) { await close(); throw error; }
}
