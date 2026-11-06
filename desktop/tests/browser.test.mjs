import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp, writeFile, readFile, readdir, rm} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createConnection} from 'node:net';
import {PassThrough} from 'node:stream';
import {createEmbeddedBrowser, MAX_PDF_BYTES, pdfFilename} from '../src/browser.mjs';
import {createBrowserProxy} from '../src/browser-proxy.mjs';

const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve = a; reject = b; }); return {promise, resolve, reject}; };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(check) { for (let i = 0; i < 150; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 5)); } assert.fail('Expected state did not arrive'); }
const preventable = () => ({prevented: false, preventDefault() { this.prevented = true; }});
class Download extends EventEmitter {
  constructor({url = 'https://papers.org/paper.pdf', filename = 'paper.pdf', mime = 'application/pdf', total = 80} = {}) { super(); Object.assign(this, {url, filename, mime, total, received: 0, cancelled: false, paused: false}); }
  getURL() { return this.url; } getURLChain() { return this.chain || [this.url]; } getFilename() { return this.filename; }
  getMimeType() { return this.mime; } getTotalBytes() { return this.total; } getReceivedBytes() { return this.received; }
  setSavePath(path) { this.path = path; } pause() { this.paused = true; } resume() { this.paused = false; }
  cancel() { this.cancelled = true; this.emit('done', {}, 'cancelled'); }
  async done(bytes = '%PDF-1.7\nmock only') { await writeFile(this.path, bytes); this.received = Buffer.byteLength(bytes); this.emit('done', {}, 'completed'); }
}
async function setup(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'knowhow-browser-test-'));
  const hooks = {}, session = new EventEmitter();
  Object.assign(session, {
    webRequest: Object.fromEntries(['onBeforeRequest','onBeforeSendHeaders','onHeadersReceived'].map(name => [name, callback => { hooks[name] = callback; }])),
    async setProxy(config) { this.proxy = config; }, async closeAllConnections() { this.connectionsClosed = true; },
    setPermissionRequestHandler(fn) { this.permissionRequest = fn; }, setPermissionCheckHandler(fn) { this.permissionCheck = fn; },
    setDevicePermissionHandler(fn) { this.devicePermission = fn; }, setDisplayMediaRequestHandler(fn) { this.displayMedia = fn; }
  });
  const web = new EventEmitter(), owner = new EventEmitter();
  const loads = [], pending = [];
  let url = '', history = [], index = -1;
  Object.assign(web, {session, destroyed: false, isDestroyed() { return this.destroyed; },
    loadURL(next) { const task = deferred(); loads.push(next); pending.push(task); this.emit('did-start-loading'); return task.promise; },
    getURL: () => url, setWebRTCIPHandlingPolicy(value) { this.webrtc = value; }, setWindowOpenHandler(fn) { this.windowOpen = fn; },
    stop() { this.stopped = (this.stopped || 0) + 1; }, reload() { this.reloaded = true; this.reloadedURL = url; }, focus() { this.focused = true; },
    close() { this.destroyed = true; }, downloadURL(value) { this.downloaded = value; },
    navigationHistory: {canGoBack: () => index > 0, canGoForward: () => index < history.length - 1,
      goBack() { url = history[--index]; web.emit('did-navigate', {}, url); }, goForward() { url = history[++index]; web.emit('did-navigate', {}, url); },
      clear() { history = url ? [url] : []; index = history.length - 1; web.historyClears = (web.historyClears || 0) + 1; }}
  });
  Object.assign(owner, {destroyed: false, isDestroyed() { return this.destroyed; }, getContentSize: () => [1000,800], webContents: {session: {}, getZoomFactor: () => options.zoom || 1}, contentView: {addChildView(view) { this.view = view; }, removeChildView() { this.view = null; }}});
  class View { constructor(config) { this.config = config; this.webContents = web; } setVisible(value) { this.visible = value; } setBounds(value) { this.bounds = value; } }
  const dialogs = [], proxy = {host: '127.0.0.1', port: 42555, username: 'mock', password: 'synthetic-only', rules: 'http://127.0.0.1:42555', closed: 0, async close() { this.closed++; }};
  const dialog = {async showMessageBox(_owner, config) { dialogs.push(['confirm', config]); return {response: 0}; }, async showSaveDialog(_owner, config) { dialogs.push(['save', config]); return {canceled: false, filePath: join(dir, 'saved.pdf')}; }, ...options.dialog};
  const browser = await createEmbeddedBrowser({window: owner, WebContentsView: View, dialog, tempDir: dir, downloadStartTimeoutMs: options.downloadStartTimeoutMs, createProxy: async () => proxy});
  t.after(async () => { await browser.close(); await rm(dir, {recursive: true, force: true}); });
  const commit = (next, task = pending.at(-1)) => { url = next; history = history.slice(0, index + 1); history.push(next); index++; web.emit('did-navigate', {}, next); web.emit('did-stop-loading'); task?.resolve(); };
  const download = value => { const item = new Download(value), event = preventable(); session.emit('will-download', event, item, web); return {item, event}; };
  const request = (name, details) => { let response; hooks[name](details, result => { response = result; }); return response; };
  return {browser, web, owner, view: owner.contentView.view, session, proxy, hooks, dialogs, loads, pending, commit, download, request, dir};
}

test('isolated sandbox, fixed fail-closed proxy, permissions, header stripping and URL boundaries', async t => {
  const h = await setup(t), p = h.view.config.webPreferences;
  assert.equal(p.partition, 'persist:knowhow-browser'); assert.equal(p.sandbox, true); assert.equal(p.contextIsolation, true);
  assert.equal(p.nodeIntegration, false); assert.equal(p.nodeIntegrationInWorker, false); assert.equal(p.nodeIntegrationInSubFrames, false);
  assert.equal(p.webSecurity, true); assert.equal(p.plugins, false); assert.equal(p.preload, undefined);
  assert.deepEqual(h.session.proxy, {mode: 'fixed_servers', proxyRules: h.proxy.rules, proxyBypassRules: '<-loopback>'});
  assert.equal(h.web.webrtc, 'disable_non_proxied_udp'); assert.equal(h.session.connectionsClosed, true);
  assert.equal(h.session.permissionCheck(), false); assert.equal(h.session.devicePermission(), false);
  h.session.permissionRequest(null, 'camera', allowed => assert.equal(allowed, false));
  h.session.displayMedia({}, grant => assert.deepEqual(grant, {}));
  for (const url of ['http://example.com','https://127.0.0.1','https://[::1]','https://192.168.0.1','https://10.1.1.1','https://0x7f000001','https://example.com:444','file:///tmp/a','javascript:alert(1)','chrome-extension://pdf/index.html','https://u:p@example.com']) {
    assert.throws(() => h.browser.command({action: 'navigate', url}));
    assert.equal(h.request('onBeforeRequest', {url, resourceType: 'script'}).cancel, true, url);
  }
  assert.equal(h.request('onBeforeRequest', {url: 'https://example.com/app.js', resourceType: 'script'}).cancel, false);
  assert.equal(h.request('onBeforeRequest', {url: 'about:blank', resourceType: 'mainFrame'}).cancel, false);
  const headers = h.request('onBeforeSendHeaders', {requestHeaders: {'X-KnowHow-Desktop': 'never-forward', 'x-knowhow-desktop': 'same', Cookie: 'remote-only'}}).requestHeaders;
  assert.deepEqual(headers, {Cookie: 'remote-only'});
  assert.deepEqual(h.request('onHeadersReceived', {url:'https://example.com', resourceType: 'mainFrame', responseHeaders: {'Content-Security-Policy': ["frame-ancestors 'none'"], 'X-Frame-Options': ['DENY'], 'Content-Type': ['text/html']}}), {});
});

test('navigation returns before page completion, stale failures cannot overwrite new navigation, native history and clear', async t => {
  const h = await setup(t);
  assert.equal(h.browser.command({action:'navigate',url:'https://example.com/one'}).loading, true);
  h.browser.command({action:'navigate',url:'https://example.com/two'});
  h.pending[0].reject(Error('old failure')); await tick(); assert.equal(h.browser.snapshot().error, '');
  h.commit('https://example.com/two');
  h.browser.command({action:'navigate',url:'https://example.com/three'}); h.commit('https://example.com/three');
  assert.equal(h.browser.snapshot().canGoBack, true);
  h.browser.command({action:'back'}); assert.equal(h.browser.snapshot().url, 'https://example.com/two');
  assert.equal(h.browser.snapshot().canGoForward, true);
  h.browser.command({action:'forward'}); assert.equal(h.browser.snapshot().url, 'https://example.com/three');
  h.browser.command({action:'reload'}); assert.equal(h.web.reloaded, true);
  h.browser.command({action:'stop'}); assert.equal(h.browser.snapshot().loading, false);
  const cleared = h.browser.command({action:'clear'}); assert.equal(cleared.url, ''); assert.equal(cleared.canGoBack, false);
  assert.equal(h.loads.at(-1), 'about:blank');
  const resurrection = preventable(); h.web.emit('will-navigate', resurrection, 'https://example.com/three'); assert.equal(resurrection.prevented, true);
  assert.equal(h.request('onBeforeRequest', {url:'https://example.com/script.js',resourceType:'script'}).cancel,true);
  h.web.emit('did-navigate', {}, 'https://example.com/three'); h.web.emit('page-title-updated', {}, 'stale');
  assert.equal(h.browser.snapshot().url, ''); assert.equal(h.browser.snapshot().title, '');
  h.commit('about:blank'); await tick(); assert.equal(h.web.historyClears, 1); assert.equal(h.browser.snapshot().canGoBack, false);
  h.browser.command({action:'clear'}); const old = h.pending.at(-1);
  h.browser.command({action:'navigate',url:'https://example.com/new'}); old.resolve(); await tick();
  assert.equal(h.web.historyClears, 1); assert.equal(h.browser.snapshot().url, 'https://example.com/new');
});

test('unsafe popups and redirects denied; safe popup reuses view; auth secrets only sent to exact proxy', async t => {
  const h = await setup(t);
  assert.deepEqual(h.web.windowOpen({url:'https://example.com/new'}), {action:'deny'}); assert.equal(h.loads.at(-1), 'https://example.com/new');
  const count = h.loads.length; h.web.windowOpen({url:'file:///etc/passwd'}); assert.equal(h.loads.length, count);
  const event = preventable(); h.web.emit('will-redirect', event, 'https://localhost/x'); assert.equal(event.prevented, true);
  for (const auth of [{isProxy:false,host:h.proxy.host,port:h.proxy.port},{isProxy:true,host:'evil.com',port:h.proxy.port},{isProxy:true,host:h.proxy.host,port:9999}]) {
    const e = preventable(); h.web.emit('login', e, {}, auth, (...args) => assert.deepEqual(args, [])); assert.equal(e.prevented, true);
  }
  assert.match(h.browser.snapshot().error, /系统浏览器/);
  h.web.emit('login', preventable(), {}, {isProxy:true,host:h.proxy.host,port:h.proxy.port}, (...args) => assert.deepEqual(args, [h.proxy.username,h.proxy.password]));
});

test('CSS bounds use zoom, clamp to content and preserve chrome; hidden view cannot focus', async t => {
  const h = await setup(t, {zoom: 1.5});
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:50,y:100,width:900,height:900}});
  assert.deepEqual(h.view.bounds, {x:75,y:150,width:925,height:650}); assert.equal(h.browser.snapshot().visible,true);
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:-50,y:0,width:300,height:300}}); assert.equal(h.view.bounds.y,80);
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:false,bounds:{x:0,y:100,width:300,height:300}});
  h.browser.command({action:'focus'}); assert.equal(h.web.focused,undefined);
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:0,y:100,width:300,height:300}}); h.browser.command({action:'focus'}); assert.equal(h.web.focused,true);
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:NaN,y:0,width:300,height:300}}); assert.equal(h.browser.snapshot().visible,false);
});

test('PDF native confirmation hides view, second request preserves job, magic checked before save, cleanup follows', async t => {
  const confirmation = deferred(), save = deferred();
  const h = await setup(t, {dialog:{showMessageBox: () => confirmation.promise, showSaveDialog: () => save.promise}});
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:0,y:100,width:900,height:600}});
  const {item} = h.download(); assert.equal(h.browser.snapshot().download.status,'awaiting_confirmation'); assert.equal(h.browser.snapshot().visible,false);
  const id = h.browser.snapshot().download.id;
  const second = h.download(); assert.equal(second.item.cancelled,true); assert.equal(h.browser.snapshot().download.id,id);
  confirmation.resolve({response:0}); await tick(); assert.equal(h.browser.snapshot().download.status,'downloading'); assert.equal(h.browser.snapshot().visible,true);
  await item.done(); await until(() => h.browser.snapshot().download.status === 'choosing_location'); assert.equal(h.browser.snapshot().visible,false);
  save.resolve({canceled:false,filePath:join(h.dir,'picked.pdf')});
  await until(() => h.browser.snapshot().download.status === 'saved');
  assert.match(await readFile(join(h.dir,'picked.pdf'),'utf8'),/^%PDF-/); assert.equal(h.browser.snapshot().visible,true);
  await until(async () => { try { await readFile(item.path); return false; } catch { return true; } });
});

test('PDF rejection, invalid magic, oversize and interruption are failures, user cancel is cancellation', async t => {
  const h = await setup(t);
  const executable = h.download({mime:'application/x-msdownload',filename:'evil.exe'}); assert.equal(executable.item.cancelled,true); assert.equal(h.browser.snapshot().download.status,'failed');
  const tooBig = h.download({total:MAX_PDF_BYTES+1}); assert.equal(tooBig.item.cancelled,true); assert.match(h.browser.snapshot().download.error,/20 MiB/);
  const invalid = h.download().item; await tick(); await invalid.done('not a PDF');
  await until(() => h.browser.snapshot().download.status === 'failed'); await tick();
  assert.match(h.browser.snapshot().download.error,/不是有效的 PDF/);
  const growing = h.download({total:0}).item; await tick(); growing.received = MAX_PDF_BYTES+1; growing.emit('updated',{},'progressing');
  assert.equal(h.browser.snapshot().download.status,'failed'); await until(async () => !await readFile(growing.path).then(() => true,() => false)); await tick();
  const interrupted = h.download().item; await tick(); interrupted.emit('updated',{},'interrupted'); assert.equal(h.browser.snapshot().download.status,'failed'); await tick();
  const cancelled = h.download().item; await tick(); h.browser.command({action:'cancel-download'}); assert.equal(cancelled.cancelled,true); assert.equal(h.browser.snapshot().download.status,'cancelled');
  assert.equal(h.dialogs.filter(x => x[0] === 'save').length,0);
});

test('cancel while native dialog is pending and owner close clean up without waiting for a response', async t => {
  const h = await setup(t,{dialog:{showMessageBox: () => new Promise(() => {})}});
  const {item} = h.download();
  await h.browser.close(); await h.browser.close();
  assert.equal(item.cancelled,true); assert.equal(h.proxy.closed,1); assert.equal(h.web.destroyed,true);
  assert.equal(h.browser.snapshot().visible,false); assert.throws(() => h.browser.command({action:'navigate',url:'https://example.com'}),/已关闭/);
  assert.deepEqual(await readdir(h.dir),[]);
});

test('main-frame PDF is converted to a download without extension access or intentional-abort errors', async t => {
  const h = await setup(t);
  h.browser.command({action:'navigate',url:'https://papers.org/paper.pdf'});
  assert.equal(h.request('onHeadersReceived',{id:1,url:'https://papers.org/paper.pdf',resourceType:'mainFrame',responseHeaders:{'Content-Type':['application/pdf']}}).cancel,true);
  await tick(); assert.equal(h.web.downloaded,'https://papers.org/paper.pdf');
  h.web.emit('did-fail-load',{},-3,'ERR_ABORTED','https://papers.org/paper.pdf',true);
  h.pending.at(-1).reject({code:'ERR_ABORTED'}); await tick(); assert.equal(h.browser.snapshot().error,'');
  h.browser.command({action:'navigate',url:'https://example.com/next'});
  h.pending.at(-1).reject(Error('network failure')); await tick(); assert.match(h.browser.snapshot().error,/加载失败/);
});

test('PDF filenames are portable, bounded and non-executable', () => {
  for (const name of ['CON.pdf','CON .pdf','nul','COM1.txt','COM¹.pdf','LPT9.pdf','../AUX.PDF']) assert.equal(pdfFilename(name),'document.pdf');
  assert.equal(pdfFilename('../../unsafe.exe'),'unsafe.exe.pdf'); assert.equal(pdfFilename('a:b?.pdf'),'a_b_.pdf'); assert.ok(pdfFilename('a'.repeat(999)).length <= 164);
});

async function tunnel(proxy, authority, authorization) {
  return new Promise((resolve,reject) => {
    const socket = createConnection({host:proxy.host,port:proxy.port}); let response = '';
    socket.on('error',reject); socket.setTimeout(2000,() => { socket.destroy(); reject(Error('proxy response timeout')); });
    socket.on('connect',() => socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n${authorization ? `Proxy-Authorization: ${authorization}\r\n` : ''}\r\n`));
    socket.on('data',data => { response += data; if (response.includes('\r\n\r\n')) { socket.destroy(); resolve(response); } });
  });
}

test('real loopback CONNECT proxy challenges unauthenticated callers and rejects unsafe destinations', async t => {
  let connections = 0;
  const proxy = await createBrowserProxy({lookup: async () => [{address:'93.184.216.34',family:4},{address:'127.0.0.1',family:4}], connect() { connections++; throw Error('must not connect'); }});
  t.after(() => proxy.close());
  const auth = 'Basic ' + Buffer.from(proxy.username + ':' + proxy.password).toString('base64');
  assert.match(await tunnel(proxy,'example.com:443'),/^HTTP\/1.1 407/);
  assert.match(await tunnel(proxy,'example.com:443','Basic wrong'),/^HTTP\/1.1 407/);
  for (const authority of ['127.0.0.1:443','[::1]:443','10.0.0.1:443','example.com:80','example.com:444','example.com:443']) assert.match(await tunnel(proxy,authority,auth),/^HTTP\/1.1 403/);
  assert.equal(connections,0);
});

test('real CONNECT relay pins validated numeric DNS answer, does not forward credentials, closes active sockets', async () => {
  const calls = []; let stream;
  const proxy = await createBrowserProxy({lookup: async (...args) => { calls.push(['lookup',...args]); return [{address:'93.184.216.34',family:4}]; }, connect(options) { calls.push(['connect',options]); stream = new PassThrough(); stream.setTimeout = () => {}; queueMicrotask(() => stream.emit('connect')); return stream; }});
  try {
    const auth = 'Basic ' + Buffer.from(proxy.username + ':' + proxy.password).toString('base64');
    assert.match(await tunnel(proxy,'example.com:443',auth),/^HTTP\/1.1 200/);
    assert.deepEqual(calls,[['lookup','example.com',{all:true,verbatim:true}],['connect',{host:'93.184.216.34',family:4,port:443}]]);
  } finally { await proxy.close(); await proxy.close(); }
  assert.equal(stream.destroyed,true);
});

test('PDF source ownership fails closed and signed URLs are not exposed in download state or dialog', async t => {
  const h = await setup(t);
  const foreign = new Download(), event = preventable(); h.session.emit('will-download',event,foreign,undefined);
  assert.equal(event.prevented,true); assert.equal(foreign.cancelled,true); assert.equal(h.browser.snapshot().download,null);
  h.download({url:'https://papers.org/paper.pdf?secret=signed-link'});
  await tick();
  assert.equal(h.browser.snapshot().download.source,'papers.org');
  assert.equal(JSON.stringify(h.browser.snapshot().download).includes('signed-link'),false);
  assert.equal(JSON.stringify(h.dialogs).includes('signed-link'),false);
  assert.throws(() => h.browser.command({action:'navigate',url:'https://example.com/' + 'x'.repeat(4096)}));
});

test('a non-PDF save path cannot silently overwrite an alternate .pdf file', async t => {
  const h = await setup(t,{dialog:{showSaveDialog: async () => ({canceled:false,filePath:join(h.dir,'chosen.exe')})}});
  await writeFile(join(h.dir,'chosen.exe.pdf'),'must remain');
  const item = h.download().item; await tick(); await item.done();
  await until(() => h.browser.snapshot().download.status === 'failed');
  assert.match(h.browser.snapshot().download.error,/以 \.pdf 结尾/);
  assert.equal(await readFile(join(h.dir,'chosen.exe.pdf'),'utf8'),'must remain');
});

test('PDF replay is allowed once without a loop, and stale responses cannot launch downloads after newer navigation', async t => {
  const h = await setup(t); let calls = 0; h.web.downloadURL = () => { calls++; };
  const headers = id => ({id,url:'https://papers.org/paper.pdf',resourceType:'mainFrame',responseHeaders:{'Content-Type':['application/pdf']}});
  h.browser.command({action:'navigate',url:'https://papers.org/paper.pdf'});
  assert.equal(h.request('onHeadersReceived',headers(1)).cancel,true); await tick(); assert.equal(calls,1);
  assert.equal(h.request('onHeadersReceived',headers(1)).cancel,true); await tick(); assert.equal(calls,1);
  assert.deepEqual(h.request('onHeadersReceived',headers(2)),{});
  assert.equal(h.request('onHeadersReceived',headers(3)).cancel,true); await tick(); assert.equal(calls,1);
  h.browser.command({action:'navigate',url:'https://example.com/new'});
  assert.equal(h.request('onHeadersReceived',headers(4)).cancel,true); await tick(); assert.equal(calls,1);
});

test('closing the owning window is safe and idempotent', async t => {
  const h = await setup(t); h.owner.destroyed = true; h.owner.emit('closed'); await h.browser.close();
  assert.equal(h.proxy.closed,1); assert.equal(h.web.destroyed,true); assert.equal(h.browser.snapshot().visible,false);
});


test('mid-download cancellation removes owned Chromium partial files as well as the target', async t => {
  const h = await setup(t); const item = h.download({total:0}).item; await tick();
  await writeFile(item.path + '.crdownload','partial');
  h.browser.command({action:'cancel-download'});
  await until(async () => !await readFile(item.path + '.crdownload').then(() => true,() => false));
  assert.equal(h.browser.snapshot().download.status,'cancelled');
});

test('startup failure closes the proxy and removes staging directories', async () => {
  const dir = await mkdtemp(join(tmpdir(),'knowhow-browser-init-')); let closed = 0;
  try {
    await assert.rejects(createEmbeddedBrowser({window:{isDestroyed:()=>false},tempDir:dir,createProxy:async()=>({close:async()=>{closed++;}}),WebContentsView:class {constructor() {throw Error('synthetic init failure');}}}),/synthetic init failure/);
    assert.equal(closed,1); assert.deepEqual(await readdir(dir),[]);
  } finally {await rm(dir,{recursive:true,force:true});}
});


test('terminal downloads allow immediate retry without prior cleanup clearing the new active job', async t => {
  const h = await setup(t);
  const interrupted = h.download().item;
  interrupted.emit('updated',{},'interrupted');
  assert.equal(h.browser.snapshot().download.status,'failed');
  const retry = h.download().item;
  assert.equal(retry.cancelled,false); assert.ok(retry.path);
  const retryId = h.browser.snapshot().download.id;
  assert.equal(h.browser.snapshot().download.status,'awaiting_confirmation');
  await until(async () => !await readdir(dirname(interrupted.path)).then(() => true,() => false));
  assert.equal(h.browser.snapshot().download.id,retryId);
  h.browser.command({action:'cancel-download'});
  assert.equal(retry.cancelled,true); assert.equal(h.browser.snapshot().download.status,'cancelled');
  const next = h.download().item;
  assert.equal(next.cancelled,false); assert.ok(next.path);
  assert.equal(h.browser.snapshot().download.status,'awaiting_confirmation');
});


for (const navigation of ['manual URL', 'in-page link']) {
  for (const outcome of ['cancel', 'save']) {
    test(`${navigation} HTML-to-PDF ${outcome} keeps document origin, download metadata and Reload truthful`, async t => {
      const confirmation = deferred();
      const h = await setup(t,{dialog:{showMessageBox:()=>confirmation.promise}});
      const html = 'https://example.com/article', pdf = 'https://papers.org/paper.pdf?token=synthetic';
      h.browser.command({action:'navigate',url:html}); h.commit(html);
      h.web.emit('page-title-updated',{},'Original HTML');
      h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:0,y:100,width:800,height:600}});
      assert.equal(h.browser.snapshot().visible,true);
      if (navigation === 'manual URL') h.browser.command({action:'navigate',url:pdf});
      else h.web.emit('will-navigate',preventable(),pdf);
      assert.equal(h.browser.snapshot().url,pdf);
      assert.equal(h.web.getURL(),html);
      assert.equal(h.browser.snapshot().visible,false, 'Old HTML must not appear beneath the pending PDF origin');
      const response = h.request('onHeadersReceived',{id:5,url:pdf,resourceType:'mainFrame',responseHeaders:{'Content-Type':['application/pdf']}});
      assert.equal(response.cancel,true);
      assert.equal(h.browser.snapshot().url,html); assert.equal(h.browser.snapshot().title,'Original HTML');
      assert.equal(h.browser.snapshot().visible,false, 'The earlier HTML address acknowledgement must not be reused after PDF diversion');
      h.browser.command({action:'layout',displayedURL:pdf,visible:true,bounds:{x:0,y:100,width:800,height:600}});
      assert.equal(h.browser.snapshot().visible,false, 'Keep hidden until the renderer has changed its address field');
      h.browser.command({action:'layout',displayedURL:html,visible:true,bounds:{x:0,y:100,width:800,height:600}});
      assert.equal(h.browser.snapshot().visible,true); await tick();
      assert.equal(h.web.downloaded,pdf, 'The download retains its own exact target');
      const item = h.download({url:pdf}).item;
      h.web.emit('did-fail-load',{},-3,'ERR_ABORTED',pdf,true);
      assert.equal(h.browser.snapshot().url,html); assert.equal(h.browser.snapshot().error,'');
      confirmation.resolve({response:outcome === 'cancel' ? 1 : 0});
      if (outcome === 'save') {await until(()=>h.browser.snapshot().download.status === 'downloading'); await item.done();}
      await until(()=>h.browser.snapshot().download.status === (outcome === 'save' ? 'saved' : 'cancelled'));
      await until(()=>h.browser.snapshot().visible);
      assert.equal(h.browser.snapshot().url,html); assert.equal(h.browser.snapshot().download.source,'papers.org');
      h.browser.command({action:'reload'});
      assert.equal(h.web.reloadedURL,html); assert.equal(h.browser.snapshot().url,html);
    });
  }
}

test('Stop restores the committed origin and title before exposing the old document', async t => {
  const h = await setup(t); const html = 'https://example.com/article', pending = 'https://papers.org/next';
  h.browser.command({action:'navigate',url:html}); h.commit(html); h.web.emit('page-title-updated',{},'Original HTML');
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:0,y:100,width:800,height:600}});
  h.browser.command({action:'navigate',url:pending}); assert.equal(h.browser.snapshot().visible,false);
  const state = h.browser.command({action:'stop'});
  assert.equal(state.url,html); assert.equal(state.title,'Original HTML'); assert.equal(state.visible,false); assert.equal(state.loading,false);
  h.browser.command({action:'layout',displayedURL:pending,visible:true,bounds:{x:0,y:100,width:800,height:600}});
  assert.equal(h.browser.snapshot().visible,false);
  h.browser.command({action:'layout',displayedURL:html,visible:true,bounds:{x:0,y:100,width:800,height:600}});
  assert.equal(h.browser.snapshot().visible,true);
  h.pending.at(-1).reject({code:'ERR_ABORTED'}); await tick();
  assert.equal(h.browser.snapshot().url,html); assert.equal(h.browser.snapshot().error,'');
  h.browser.command({action:'reload'}); assert.equal(h.web.reloadedURL,html);
});

test('Reload retries a displayed failed target rather than silently reloading old hidden HTML', async t => {
  const h = await setup(t); const html = 'https://example.com/article', pending = 'https://papers.org/next';
  h.browser.command({action:'navigate',url:html}); h.commit(html);
  h.browser.command({action:'layout',displayedURL:h.browser.snapshot().url,visible:true,bounds:{x:0,y:100,width:800,height:600}});
  h.browser.command({action:'navigate',url:pending}); h.pending.at(-1).reject(Error('synthetic network failure')); await tick();
  assert.equal(h.browser.snapshot().url,pending); assert.equal(h.browser.snapshot().visible,false);
  h.browser.command({action:'reload'});
  assert.equal(h.loads.at(-1),pending); assert.equal(h.web.reloaded,undefined);
  h.commit(pending); assert.equal(h.browser.snapshot().visible,false);
  h.browser.command({action:'layout',displayedURL:pending,visible:true,bounds:{x:0,y:100,width:800,height:600}});
  assert.equal(h.browser.snapshot().visible,true);
});


test('native content requires a fresh exact address-field acknowledgement after commit', async t => {
  const h = await setup(t), url = 'https://example.com/paper';
  const bounds = {x:0,y:100,width:800,height:600};
  h.browser.command({action:'navigate',url});
  h.browser.command({action:'layout',visible:true,displayedURL:url,bounds});
  assert.equal(h.browser.snapshot().visible,false);
  h.commit(url);
  assert.equal(h.browser.snapshot().visible,false, 'Pre-commit acknowledgement cannot reopen a committed document');
  h.browser.command({action:'layout',visible:true,bounds});
  assert.equal(h.browser.snapshot().visible,false, 'Missing acknowledgement fails closed');
  for (const displayedURL of ['https://evil.org/',url + ' ',url + '#other',null,42]) {
    h.browser.command({action:'layout',visible:true,displayedURL,bounds});
    assert.equal(h.browser.snapshot().visible,false);
  }
  h.browser.command({action:'layout',visible:true,displayedURL:url,bounds});
  assert.equal(h.browser.snapshot().visible,true);
});


test('blank-to-PDF exposes pending work, then confirmation and completion without a false page URL', async t => {
  const h = await setup(t), url = 'https://papers.org/paper.pdf';
  h.browser.command({action:'navigate',url});
  h.request('onHeadersReceived',{id:21,url,resourceType:'mainFrame',responseHeaders:{'Content-Type':['application/pdf']}});
  assert.equal(h.browser.snapshot().url,''); assert.equal(h.browser.snapshot().download.status,'starting');
  assert.equal(h.browser.snapshot().download.source,'papers.org');
  await tick(); const item = h.download({url}).item;
  assert.equal(h.browser.snapshot().download.status,'awaiting_confirmation');
  await until(()=>h.browser.snapshot().download.status === 'downloading'); await item.done();
  await until(()=>h.browser.snapshot().download.status === 'saved');
  assert.equal(h.browser.snapshot().url,'');
});

test('never-starting PDF download fails clearly and late items cannot revive a timed-out request', async t => {
  const h = await setup(t,{downloadStartTimeoutMs:20}), url = 'https://papers.org/paper.pdf';
  h.browser.command({action:'navigate',url});
  h.request('onHeadersReceived',{id:22,url,resourceType:'mainFrame',responseHeaders:{'Content-Type':['application/pdf']}});
  await until(()=>h.browser.snapshot().download.status === 'failed');
  assert.match(h.browser.snapshot().download.error,/未能开始/); assert.equal(h.browser.snapshot().url,'');
  const late = h.download({url}); assert.equal(late.item.cancelled,true);
  assert.equal(h.browser.snapshot().download.status,'failed');
});

test('downloadURL startup error is reported in download state and cancels its timeout', async t => {
  const h = await setup(t), url = 'https://papers.org/paper.pdf';
  h.web.downloadURL = () => {throw Error('synthetic download startup failure');};
  h.browser.command({action:'navigate',url});
  h.request('onHeadersReceived',{id:23,url,resourceType:'mainFrame',responseHeaders:{'Content-Type':['application/pdf']}});
  await until(()=>h.browser.snapshot().download.status === 'failed');
  assert.match(h.browser.snapshot().download.error,/PDF 下载失败/); assert.equal(h.browser.snapshot().url,'');
});
