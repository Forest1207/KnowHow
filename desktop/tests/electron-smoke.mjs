// Run with Electron (not node --test). Temporary workspace, no remote requests.
import {app, BrowserWindow, WebContentsView, session, safeStorage, dialog} from 'electron';
import {mkdtempSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';

const started = Date.now();
let directory, server, window, browser, finishing, stage = 'bootstrap';
const log = message => console.log(`[electron-smoke +${Date.now() - started}ms] ${message}`);
// Never print capability headers, encryption keys, request bodies or profiles.
const errorText = error => String(error?.message || error).replace(/[a-f0-9]{64}/gi, '[redacted]').slice(0, 1000);

async function step(name, work, timeoutMs = 15_000) {
  stage = name; log(`START ${name}`);
  let timer;
  try {
    const result = await Promise.race([
      Promise.resolve().then(work),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error(`${name} timed out after ${timeoutMs}ms`)), timeoutMs); }),
    ]);
    log(`PASS ${name}`);
    return result;
  } finally { clearTimeout(timer); }
}

async function finish(code, error) {
  if (finishing) return finishing;
  if (error) console.error(`[electron-smoke] FAIL ${stage}: ${errorText(error)}`);
  finishing = (async () => {
    // Independent cleanup deadlines ensure one stuck close cannot hide failures.
    for (const [name, work] of [
      ['close embedded browser', () => browser?.close()],
      ['destroy renderer', () => { if (window && !window.isDestroyed()) window.destroy(); }],
      ['close local server', () => server?.close()],
    ]) {
      try { await step(name, work, 5000); }
      catch (cleanupError) { code = 1; console.error(`[electron-smoke] FAIL ${name}: ${errorText(cleanupError)}`); }
    }
    // Chromium can retain profile handles until app.exit on Windows. Removal is
    // best effort and limited to the generated test directory, never a profile.
    if (directory) { try { rmSync(directory, {recursive: true, force: true}); } catch { log('Temporary workspace removal deferred to runner disposal'); } }
    clearTimeout(watchdog);
    log(code === 0 ? 'PASS Electron renderer, isolated browser initialization, private API, real PDF worker, OS encryption (no live website)' : 'FAIL Electron smoke');
    app.exit(code);
  })();
  return finishing;
}

// Install these before application imports; Electron otherwise shows an error
// dialog on uncaught startup errors and leaves unattended CI waiting for input.
process.on('uncaughtException', error => { void finish(1, error); });
process.on('unhandledRejection', error => { void finish(1, error); });
// Suppress default quit while bounded cleanup is still closing the server.
app.on('window-all-closed', () => {});
const watchdog = setTimeout(() => {
  console.error(`[electron-smoke] FAIL overall deadline (90s), last stage: ${stage}`);
  app.exit(1);
}, 90_000);

async function run() {
  log(`BOOT Electron ${process.versions.electron}, Node ${process.versions.node}, ${process.platform}`);
  directory = mkdtempSync(join(tmpdir(), 'knowhow-electron-smoke-'));
  const shell = join(directory, 'shell');
  mkdirSync(shell, {recursive: true});
  // These must run synchronously before ready, and setPath needs an existing dir.
  app.setPath('userData', shell);
  app.setPath('sessionData', shell);
  await step('app ready', () => app.whenReady());
  const [{startLocalServer}, {secureSession}, {createEmbeddedBrowser}] = await step('application imports', () => Promise.all([
    import('../src/server.mjs'), import('../src/window-security.mjs'), import('../src/browser.mjs'),
  ]));
  const secret = randomBytes(32).toString('hex');
  await step('OS encryption', () => {
    assert.equal(safeStorage.isEncryptionAvailable(), true, 'OS credential protection unavailable');
    assert.equal(safeStorage.decryptString(safeStorage.encryptString(secret)), secret);
  });
  await step('local server', async () => {
    server = await startLocalServer({dataDir: join(directory, 'workspace'), buildDir: resolve(import.meta.dirname, '../build'), encryptionKey: secret, browser: {snapshot: () => browser?.snapshot(), command: input => browser?.command(input)}, fetchImpl: async () => { throw Error('unexpected outbound request'); }});
  });
  const partition = session.fromPartition('knowhow-smoke');
  window = new BrowserWindow({show: false, webPreferences: {session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true}});
  window.webContents.on('render-process-gone', (_event, details) => { void finish(1, Error(`Renderer exited: ${details.reason} (${details.exitCode})`)); });
  window.webContents.on('did-fail-load', (_event, code, description, _url, mainFrame) => { log(`Renderer load failure: ${code}, mainFrame=${mainFrame}, ${errorText(description)}`); });
  secureSession(partition, window, server);
  // Observe the real hook without replacing it or exposing its capability value.
  partition.webRequest.onSendHeaders(details => {
    const url = new URL(details.url);
    if (url.origin === server.origin && (url.pathname === '/api/desktop/status' || url.pathname.startsWith('/pdfjs/'))) {
      const capability = Object.entries(details.requestHeaders).some(([key, value]) => key.toLowerCase() === 'x-knowhow-desktop' && value === server.token);
      log(`REQUEST ${url.pathname} type=${details.resourceType} owned=${details.webContentsId === window.webContents.id} capability=${capability}`);
    }
  });
  partition.webRequest.onCompleted(details => {
    const url = new URL(details.url);
    if (url.origin === server.origin && (details.statusCode >= 400 || url.pathname.startsWith('/pdfjs/'))) log(`RESPONSE ${url.pathname} status=${details.statusCode}`);
  });
  await step('isolated browser initialization', async () => {
    browser = await createEmbeddedBrowser({window, partition: 'persist:knowhow-browser-smoke', WebContentsView, dialog, tempDir: join(directory, 'downloads')});
    assert.throws(() => browser.command({action: 'navigate', url: 'http://127.0.0.1'}));
    assert.equal(browser.snapshot().url, '');
  });
  window.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  await step('load local UI', () => window.loadURL(server.origin + '/#subscriptions'));
  await step('UI ready', () => window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const deadline = Date.now() + 10000;
    const check = () => {
      if (document.querySelector('.desktop-status-button')?.textContent === '本机存储') return resolve();
      if (Date.now() >= deadline) return reject(Error('UI did not become ready'));
      setTimeout(check, 50);
    };
    check();
  })`));
  const result = await step('private renderer API', () => window.webContents.executeJavaScript(`(async () => {
    const response = await fetch('/api/desktop/status', {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw Error('Private status API returned HTTP ' + response.status);
    const status = await response.json();
    return {local: status.mode, composer: !!document.querySelector('#researchQuestion'), node: typeof require};
  })()`));
  assert.deepEqual(result, {local: 'local', composer: true, node: 'undefined'});
  await step('PDF module import', () => window.webContents.executeJavaScript(`import('/pdfjs/pdf.mjs').then(() => true)`));
  await step('real PDF worker', () => window.webContents.executeJavaScript(`(async () => {
    const pdf = await import('/pdfjs/pdf.mjs');
    pdf.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.mjs';
    const worker = new pdf.PDFWorker();
    let timer;
    try {
      await Promise.race([worker.promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('PDF worker readiness timed out')), 10000); })]);
      if (!(worker.port instanceof Worker)) throw Error('PDF.js fell back to a fake worker');
      return true;
    } finally { clearTimeout(timer); worker.destroy(); }
  })()`));
}

// Electron awaits ESM entry evaluation before ready. Do not top-level await run()
// or app.whenReady(): that would make each wait for the other indefinitely.
void run().then(() => finish(0), error => finish(1, error));
