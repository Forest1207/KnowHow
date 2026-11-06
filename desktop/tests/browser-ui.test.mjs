import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import {Script} from 'node:vm';

// Renderer contract tests with a fake native controller. These are not Electron
// or Windows GUI tests; bounds are explicit because jsdom has no layout engine.
const source = readFileSync(new URL('../ui/desktop-browser.js', import.meta.url), 'utf8');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, message = 'browser renderer did not settle') {
  for (let index = 0; index < 150; index++) { if (predicate()) return; await wait(5); }
  assert.ok(predicate(), message);
}
const blank = () => ({url: '', title: '', loading: false, canGoBack: false, canGoForward: false, visible: false, error: null, download: null});
function fixture() {
  const errors = [], log = new VirtualConsole();
  log.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM('<body data-view="web"><main id="content"></main><dialog id="settings"></dialog></body>', {url: 'http://127.0.0.1:1234/#web', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: log});
  const w = dom.window, calls = [], notices = [], copied = [];
  let state = blank(), history = [], index = -1, rect = {left: 200, top: 120, right: 1000, bottom: 700};
  let getHook = null, actionHook = null, externalResult = {opened: false, reason: 'cancelled'};
  const originalTimeout = w.setTimeout.bind(w);
  // Speed up polling but retain normal request timeouts and animation frames.
  w.setTimeout = (callback, delay, ...args) => originalTimeout(callback, delay >= 700 && delay <= 3000 ? 35 : delay, ...args);
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Object.assign(w, {AbortController, scrollTo() {}});
  Object.defineProperty(w, 'devicePixelRatio', {value: 2});
  w.HTMLElement.prototype.getBoundingClientRect = function () { return this.id === 'desktopBrowserViewport' ? {...rect, width: rect.right - rect.left, height: rect.bottom - rect.top} : {left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0}; };
  Object.defineProperty(w.navigator, 'clipboard', {value: {writeText: async text => copied.push(text)}});
  w.notify = (text, error) => notices.push({text, error});
  w.open = () => { throw Error('remote pages must not use app-owned popup'); };
  w.fetch = async (url, options = {}) => {
    const payload = options.body ? JSON.parse(options.body) : null;
    calls.push({url, payload, options, displayedAtSend: w.document.querySelector('#webAddress')?.value || ''});
    if (url === '/api/desktop/open-external') return {ok: true, json: async () => externalResult};
    assert.equal(url, '/api/desktop/browser');
    if (!payload && getHook) return {ok: true, json: async () => getHook()};
    if (payload && actionHook) { const result = actionHook(payload); if (result) return result; }
    if (payload?.action === 'navigate') {
      history = history.slice(0, index + 1).concat(payload.url); index = history.length - 1;
      state = {...blank(), url: payload.url, title: 'Page ' + index, canGoBack: index > 0};
    } else if (payload?.action === 'back' || payload?.action === 'forward') {
      index += payload.action === 'back' ? -1 : 1;
      state = {...state, url: history[index], canGoBack: index > 0, canGoForward: index < history.length - 1, error: null, loading: false};
    } else if (payload?.action === 'clear') { state = blank(); history = []; index = -1; }
    else if (payload?.action === 'stop') state = {...state, loading: false};
    else if (payload?.action === 'layout') state = {...state, visible: payload.visible && payload.displayedURL === state.url};
    else if (payload?.action === 'cancel-download' && state.download?.status === 'downloading') state = {...state, download: {...state.download, status: 'cancelled'}};
    const snapshot = structuredClone(state);
    return {ok: true, json: async () => snapshot};
  };
  new Script(`let view = 'web'; let busy = false; let sessionExpired = false;
    function webReaderURL(value) { const url = new URL(value); if (url.protocol !== 'https:') throw Error('仅支持 HTTPS 地址'); return url.href; }
    function render() { document.body.dataset.view = view; const content = document.getElementById('content'); content.replaceChildren(); if (view === 'web') webReader(content); }
    function switchView(value) { view = value; render(); }
  `).runInContext(dom.getInternalVMContext());
  new Script(source, {filename: 'desktop-browser.js'}).runInContext(dom.getInternalVMContext());
  return {
    w, calls, errors, notices, copied,
    get state() { return state; }, set state(next) { state = {...state, ...next}; },
    set rect(value) { rect = value; }, set getHook(value) { getHook = value; }, set actionHook(value) { actionHook = value; },
    set externalResult(value) { externalResult = value; },
    lastLayout: () => calls.filter(call => call.payload?.action === 'layout').at(-1)?.payload,
    reads: () => calls.filter(call => !call.payload).length,
    actions: () => calls.filter(call => call.payload && call.payload.action !== 'layout').map(call => call.payload),
    close() { w.dispatchEvent(new w.Event('pagehide')); dom.window.close(); }
  };
}

test('native navigation keeps toolbar DOM and typed address, follows page history, copies final URL', async () => {
  const f = fixture(), w = f.w;
  try {
    assert.equal(w.openWebAddress('https://example.com/one', true), true);
    await until(() => w.webTarget()?.url === 'https://example.com/one' && !f.state.loading && f.reads() > 0);
    const input = w.document.querySelector('#webAddress');
    assert.equal(w.document.querySelector('iframe'), null);
    assert.equal(f.calls.some(call => call.url.includes('/api/web/frame')), false);
    assert.equal(f.calls.some(call => call.url.includes('open-external')), false);
    input.focus(); input.value = 'https://typed.example/pending'; input.dispatchEvent(new w.Event('input'));
    f.state = {url: 'https://example.com/clicked-link', canGoBack: true, title: 'Clicked page'};
    await until(() => w.webTarget()?.url === 'https://example.com/clicked-link');
    assert.equal(w.document.querySelector('#webAddress'), input);
    assert.equal(input.value, 'https://typed.example/pending');
    assert.equal(w.document.querySelector('#webBack').disabled, false);
    w.copyWebAddress(); await until(() => f.copied.length === 1);
    assert.equal(f.copied[0], 'https://example.com/clicked-link');
    input.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape'}));
    assert.equal(input.value, 'https://example.com/clicked-link');
    w.openWebAddress('https://example.com/two');
    await until(() => f.actions().filter(x => x.action === 'navigate').length === 2);
    w.stepWebAddress(-1); await until(() => w.webTarget()?.url === 'https://example.com/one');
    assert.equal(w.webCanGoForward(), true);
    w.stepWebAddress(1); await until(() => w.webTarget()?.url === 'https://example.com/two');
    assert.deepEqual(f.errors, []);
  } finally { f.close(); }
});

test('layout reports CSS bounds without device-pixel scaling, resizes and hides for overlays and other views', async () => {
  const f = fixture(), w = f.w;
  try {
    w.openWebAddress('https://example.com/one'); await until(() => f.lastLayout()?.visible);
    assert.deepEqual(f.lastLayout().bounds, {x: 200, y: 120, width: 800, height: 580});
    f.rect = {left: 220.4, top: 100.2, right: 920.8, bottom: 600.9};
    for (let i = 0; i < 20; i++) w.dispatchEvent(new w.Event('resize'));
    await until(() => f.lastLayout()?.bounds.x === 221);
    assert.deepEqual(f.lastLayout().bounds, {x: 221, y: 101, width: 699, height: 499});
    const menu = w.document.querySelector('.web-menu'); menu.open = true;
    await until(() => f.lastLayout()?.visible === false);
    menu.open = false; await until(() => f.lastLayout()?.visible === true);
    const dialog = w.document.querySelector('#settings'); dialog.setAttribute('open', '');
    await until(() => f.lastLayout()?.visible === false);
    dialog.removeAttribute('open'); await until(() => f.lastLayout()?.visible === true);
    Object.defineProperty(w.document, 'hidden', {configurable: true, value: true});
    w.document.dispatchEvent(new w.Event('visibilitychange')); await until(() => f.lastLayout()?.visible === false);
    const reads = f.reads(); await wait(100); assert.equal(f.reads(), reads);
    Object.defineProperty(w.document, 'hidden', {configurable: true, value: false});
    w.document.dispatchEvent(new w.Event('visibilitychange')); await until(() => f.lastLayout()?.visible === true);
    w.switchView('library'); await until(() => f.lastLayout()?.visible === false);
    const awayReads = f.reads(); await wait(100); assert.equal(f.reads(), awayReads);
    w.switchView('web'); await until(() => f.lastLayout()?.visible === true);
    assert.equal(w.document.querySelector('#webAddress').value, 'https://example.com/one');
    assert.equal(f.actions().filter(x => x.action === 'navigate').length, 1);
  } finally { f.close(); }
});

test('repeated navigation serialises commands and ignores stale responses after Close/reopen', async () => {
  const f = fixture(), w = f.w; let finish;
  try {
    f.actionHook = payload => payload.action === 'navigate' && payload.url.endsWith('/slow') ? new Promise(resolve => { finish = resolve; }) : null;
    w.openWebAddress('https://example.com/slow'); await until(() => typeof finish === 'function');
    w.openWebAddress('https://example.com/new'); w.clearWebReader(); assert.equal(w.webTarget(), null);
    w.openWebAddress('https://example.com/reopened');
    finish({ok: true, json: async () => ({...blank(), url: 'https://example.com/slow'})});
    await until(() => f.state.url === 'https://example.com/reopened' && f.reads() > 0);
    assert.equal(w.webTarget().url, 'https://example.com/reopened');
    assert.equal(w.document.querySelector('#webAddress').value, 'https://example.com/reopened');
    assert.deepEqual(f.actions().map(x => x.action), ['navigate', 'navigate', 'clear', 'navigate']);
    w.clearWebReader(); await until(() => f.state.url === '' && f.lastLayout()?.visible === false);
    const reads = f.reads(); await wait(120); assert.equal(f.reads(), reads);
    w.openWebAddress('https://example.com/final'); await until(() => f.lastLayout()?.visible === true && f.reads() > reads);
    // Same-tick close/reopen still needs fresh bounds for the replacement view.
    w.clearWebReader(); w.openWebAddress('https://example.com/immediate');
    await until(() => f.state.url === 'https://example.com/immediate' && f.state.visible === true);
  } finally { f.close(); }
});

test('one status read at a time; late polls cannot replace new navigation or reopen a cleared page', async () => {
  const f = fixture(), w = f.w; let finish;
  try {
    w.openWebAddress('https://example.com/one'); await until(() => f.reads() > 0);
    f.getHook = () => new Promise(resolve => { finish = resolve; }); await until(() => typeof finish === 'function');
    const reads = f.reads(); await wait(110); assert.equal(f.reads(), reads);
    w.openWebAddress('https://example.com/newer'); await until(() => f.state.url === 'https://example.com/newer');
    f.getHook = null; finish({...blank(), url: 'https://example.com/old-snapshot'}); await wait(20);
    assert.equal(w.webTarget().url, 'https://example.com/newer');
    finish = null; f.getHook = () => new Promise(resolve => { finish = resolve; }); await until(() => typeof finish === 'function');
    w.clearWebReader(); await until(() => f.state.url === '');
    f.getHook = null; finish({...blank(), url: 'https://example.com/newer'}); await wait(100);
    assert.equal(w.webTarget(), null); assert.equal(f.lastLayout()?.visible, false);
  } finally { f.close(); }
});

test('in-flight layout coalesces to latest hidden state without replacing navigation', async () => {
  const f = fixture(), w = f.w; let finish;
  try {
    w.openWebAddress('https://example.com/one'); await until(() => f.lastLayout()?.visible);
    f.actionHook = payload => payload.action === 'layout' && payload.visible ? new Promise(resolve => { finish = resolve; }) : null;
    f.rect = {left: 250, top: 100, right: 950, bottom: 650}; w.dispatchEvent(new w.Event('resize'));
    await until(() => typeof finish === 'function');
    const count = f.calls.filter(call => call.payload?.action === 'layout').length;
    w.document.querySelector('#settings').setAttribute('open', '');
    for (let i = 0; i < 30; i++) w.dispatchEvent(new w.Event('resize'));
    await wait(30); assert.equal(f.calls.filter(call => call.payload?.action === 'layout').length, count);
    f.actionHook = null; finish({ok: true, json: async () => ({...blank(), url: 'https://example.com/stale-layout-snapshot'})});
    await until(() => f.lastLayout()?.visible === false); assert.equal(w.webTarget().url, 'https://example.com/one');
  } finally { f.close(); }
});

test('a delayed PDF restore updates the focused clean address before acknowledging native visibility', async () => {
  const f = fixture(), w = f.w; let finish;
  try {
    const htmlURL = 'https://example.com/article', pdfURL = 'https://papers.example/paper.pdf';
    w.openWebAddress(htmlURL); await until(() => f.state.visible);
    const input = w.document.querySelector('#webAddress'); input.focus();
    input.value = pdfURL; input.dispatchEvent(new w.Event('input'));
    input.closest('form').dispatchEvent(new w.Event('submit', {cancelable: true}));
    await until(() => f.state.url === pdfURL && f.state.visible);
    f.getHook = () => new Promise(resolve => { finish = resolve; });
    await until(() => typeof finish === 'function');
    // Native restores the prior committed HTML while a renderer poll is held.
    f.state = {url: htmlURL, title: 'Restored article', visible: false, download: {status: 'starting', filename: 'paper.pdf'}};
    f.rect = {left: 210, top: 120, right: 1000, bottom: 700}; w.dispatchEvent(new w.Event('resize'));
    await until(() => f.lastLayout()?.bounds.x === 210);
    assert.equal(input.value, pdfURL);
    assert.equal(f.lastLayout().displayedURL, pdfURL);
    assert.equal(f.state.visible, false, 'old HTML must remain hidden while the address still shows PDF');
    const before = f.calls.length;
    f.getHook = null; finish(structuredClone(f.state));
    await until(() => input.value === htmlURL && f.state.visible);
    assert.equal(w.document.activeElement, input, 'focus must not block a submitted address update');
    const acknowledgement = f.calls.slice(before).find(call => call.payload?.action === 'layout' && call.payload.visible);
    assert.ok(acknowledgement);
    assert.equal(acknowledgement.payload.displayedURL, htmlURL);
    assert.equal(acknowledgement.displayedAtSend, htmlURL, 'the real input must change before native visibility is acknowledged');
  } finally { f.close(); }
});

test('unsent address drafts hide the native view and survive blur/status until Escape acknowledges the current URL', async () => {
  const f = fixture(), w = f.w; let finish;
  try {
    w.openWebAddress('https://example.com/one'); await until(() => f.state.visible);
    f.getHook = () => new Promise(resolve => { finish = resolve; }); await until(() => typeof finish === 'function');
    const input = w.document.querySelector('#webAddress'), draft = 'https://typed.example/not-submitted';
    input.focus(); input.value = draft; input.dispatchEvent(new w.Event('input'));
    await until(() => f.lastLayout()?.displayedURL === draft && f.lastLayout()?.visible === false);
    assert.equal(f.state.visible, false);
    input.value = draft + '-on-blur'; input.blur();
    await until(() => f.lastLayout()?.displayedURL === draft + '-on-blur');
    f.state = {url: 'https://example.com/redirected', visible: false};
    f.getHook = null; finish(structuredClone(f.state));
    await until(() => w.webTarget()?.url === f.state.url);
    assert.equal(input.value, draft + '-on-blur', 'an unsent draft must not be overwritten by status updates');
    assert.equal(f.state.visible, false);
    input.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape'}));
    await until(() => f.state.visible);
    assert.equal(input.value, 'https://example.com/redirected');
    assert.equal(f.lastLayout().displayedURL, input.value);
  } finally { f.close(); }
});

test('Stop and status refresh replay same-URL layout after native address acknowledgement resets', async () => {
  const f = fixture(), w = f.w; let finish;
  try {
    w.openWebAddress('https://example.com/article'); await until(() => f.state.visible);
    const input = w.document.querySelector('#webAddress'); input.focus();
    const layouts = () => f.calls.filter(call => call.payload?.action === 'layout').length;
    const beforeStop = layouts();
    f.actionHook = payload => {
      if (payload.action !== 'stop') return null;
      f.state = {loading: false, visible: false};
      return {ok: true, json: async () => structuredClone(f.state)};
    };
    w.stopWebAddress();
    await until(() => layouts() > beforeStop && f.state.visible);
    assert.equal(f.lastLayout().displayedURL, input.value);
    f.actionHook = null;
    f.getHook = () => new Promise(resolve => { finish = resolve; }); await until(() => typeof finish === 'function');
    f.state = {visible: false};
    const beforeStatus = layouts();
    f.getHook = null; finish(structuredClone(f.state));
    await until(() => layouts() > beforeStatus && f.state.visible);
    assert.equal(f.lastLayout().displayedURL, 'https://example.com/article');
  } finally { f.close(); }
});

test('first-page PDF download keeps a blank-URL session observable through saved/cancelled and stops on Close', async () => {
  const f = fixture(), w = f.w, status = () => w.document.querySelector('#webPopupStatus').textContent;
  try {
    f.actionHook = payload => {
      if (payload.action !== 'navigate') return null;
      f.state = blank();
      return {ok: true, json: async () => structuredClone(f.state)};
    };
    w.openWebAddress('https://papers.example/first.pdf');
    await until(() => f.reads() > 0 && w.document.querySelector('#webAddress').value === '');
    assert.equal(w.webTarget(), null);
    assert.equal(w.document.querySelector('#webClose').disabled, false);
    const beforeDownload = f.reads();
    f.state = {download: {status: 'starting', filename: 'first.pdf'}};
    await until(() => status().includes('正在准备 PDF 下载') && f.reads() > beforeDownload);
    for (const [value, text] of [['awaiting_confirmation', '等待确认'], ['downloading', '正在下载 PDF'], ['choosing_location', '请选择保存位置'], ['saved', '已保存到所选位置'], ['cancelled', '已取消 PDF']]) {
      f.state = {download: {status: value, filename: 'first.pdf'}};
      await until(() => status().includes(text));
    }
    assert.equal(f.lastLayout()?.visible, false);
    assert.equal(f.lastLayout()?.displayedURL, '');
    Object.defineProperty(w.document, 'hidden', {configurable: true, value: true}); w.document.dispatchEvent(new w.Event('visibilitychange'));
    const hiddenReads = f.reads(); await wait(100); assert.equal(f.reads(), hiddenReads);
    Object.defineProperty(w.document, 'hidden', {configurable: true, value: false}); w.document.dispatchEvent(new w.Event('visibilitychange'));
    await until(() => f.reads() > hiddenReads);
    w.document.querySelector('#webClose').click(); await until(() => f.actions().at(-1)?.action === 'clear');
    const closedReads = f.reads(); await wait(100); assert.equal(f.reads(), closedReads);
    assert.equal(w.document.querySelector('#webClose').disabled, true);
  } finally { f.close(); }
});

test('Stop, network failure, PDF statuses and explicit external-browser results are distinct', async () => {
  const f = fixture(), w = f.w, status = () => w.document.querySelector('#webPopupStatus').textContent;
  try {
    w.openWebAddress('https://example.com/paper'); await until(() => f.reads() > 0);
    f.state = {loading: true}; await until(() => w.document.querySelector('#webReload').title === '停止加载');
    w.document.querySelector('#webReload').click(); await until(() => f.actions().some(x => x.action === 'stop') && status().includes('已停止'));
    f.state = {error: {code: -105, message: 'ERR_NAME_NOT_RESOLVED'}};
    await until(() => status().includes('网页加载失败') && f.lastLayout()?.visible === false);
    assert.equal(w.document.querySelector('.desktop-browser-empty button').hidden, false);
    f.state = {error: null, download: {status: 'awaiting_confirmation', filename: 'paper.pdf'}}; await until(() => status().includes('等待确认'));
    f.state = {download: {status: 'downloading', filename: 'paper.pdf', receivedBytes: 50, totalBytes: 100}}; await until(() => status().includes('50%'));
    f.state = {download: {status: 'cancelled', filename: 'paper.pdf'}}; await until(() => status().includes('已取消 PDF'));
    f.state = {download: {status: 'saved', filename: 'paper.pdf'}}; await until(() => status().includes('已保存到所选位置'));
    await w.popoutWebAddress(); assert.match(status(), /已取消在系统浏览器/);
    f.externalResult = {opened: true}; await w.popoutWebAddress(); assert.match(status(), /应用内网页仍保留/);
    assert.equal(w.webTarget().url, 'https://example.com/paper');
    assert.match(w.document.querySelector('.desktop-browser-note').textContent, /登录、机构订阅与付费限制仍适用/);
    assert.equal(w.openWebAddress('file:///secret'), false); assert.match(f.notices.at(-1).text, /HTTPS/);
  } finally { f.close(); }
});

test('PDF cancellation is enabled only during download and sends cancel-download', async () => {
  const f = fixture(), w = f.w;
  try {
    const cancel = () => w.document.querySelector('#webCancelDownload');
    assert.equal(cancel().disabled, true);
    w.openWebAddress('https://example.com/paper'); await until(() => f.reads() > 0);
    f.state = {download: {status: 'awaiting_confirmation', filename: 'paper.pdf'}}; await wait(80);
    assert.equal(cancel().disabled, true); w.cancelWebDownload(); assert.equal(f.actions().some(x => x.action === 'cancel-download'), false);
    f.state = {download: {status: 'downloading', filename: 'paper.pdf'}}; await until(() => !cancel().disabled);
    cancel().click(); await until(() => f.actions().some(x => x.action === 'cancel-download') && cancel().disabled);
    assert.equal(f.state.download.status, 'cancelled');
    f.state = {download: {status: 'choosing_location', filename: 'paper.pdf'}}; await wait(80); assert.equal(cancel().disabled, true);
  } finally { f.close(); }
});

test('pagehide disposes timers/observers; late work cannot create a status heartbeat', async () => {
  const f = fixture(), w = f.w;
  try {
    w.openWebAddress('https://example.com/one'); await until(() => f.reads() > 0);
    w.dispatchEvent(new w.Event('pagehide'));
    const reads = f.reads(), calls = f.calls.length;
    w.dispatchEvent(new w.Event('resize')); w.document.body.classList.add('changed');
    w.webReader(w.document.querySelector('#content')); w.document.dispatchEvent(new w.Event('visibilitychange'));
    await wait(120); assert.equal(f.reads(), reads); assert.equal(f.calls.length, calls);
    assert.equal(f.actions().at(-1).action, 'clear'); assert.equal(w.openWebAddress('https://example.com/two'), false);
  } finally { f.close(); }
});
