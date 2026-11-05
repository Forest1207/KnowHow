import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM, VirtualConsole} from 'jsdom';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {webcrypto} from 'node:crypto';
import {startLocalServer} from '../src/server.mjs';
const nativeFetch = globalThis.fetch;
test('desktop UI keeps real composer and other views, repeated navigation/status/settings work', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'knowhow-ui-')), buildDir = resolve(import.meta.dirname, '../build');
  const server = await startLocalServer({dataDir: directory, buildDir, fetchImpl: async () => { throw Error('unexpected external request'); }});
  const errors = [], log = new VirtualConsole(); log.on('jsdomError', e => { if (!/window.scrollTo|Not implemented: navigation/.test(e.message)) errors.push(e.message); });
  const html = readFileSync(join(buildDir, 'ui/index.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  const dom = new JSDOM(html, {url: server.origin + '/#subscriptions', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: log});
  const w = dom.window;
  Object.defineProperty(w, 'crypto', {value: webcrypto});
  Object.assign(w, {structuredClone, TextEncoder, TextDecoder, AbortController, AbortSignal, Request, Response, Headers, ResizeObserver: class {observe() {} disconnect() {}}, matchMedia: () => ({matches: false, addEventListener() {}, removeEventListener() {}}), scrollTo() {}, confirm: () => false});
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  const requests = [];
  w.fetch = (url, options = {}) => { requests.push(String(url)); return nativeFetch(new URL(url, server.origin), {...options, headers: {...options.headers, 'x-knowhow-desktop': server.token, origin: server.origin}}); };
  async function until(predicate) { for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(r => setTimeout(r, 10)); } assert.ok(predicate(), 'DOM state did not settle'); }
  try {
    for (const name of ['app.js', 'appearance.js', 'desktop.js']) w.eval(readFileSync(join(buildDir, 'ui', name), 'utf8'));
    await until(() => w.document.querySelector('.desktop-status-button')?.textContent === '本机存储');
    const composer = w.document.querySelector('#researchQuestion'); assert.ok(composer); composer.value = '保留未发送问题';
    w.document.querySelector('.desktop-status-button').click();
    await until(() => w.document.querySelector('#desktopStatusDialog').hasAttribute('open'));
    assert.match(w.document.querySelector('#desktopStatusDialog').textContent, /未启用云端同步/);
    assert.match(w.document.querySelector('#desktopStatusDialog').textContent, /任意代码执行/);
    w.document.querySelector('#desktopStatusDialog .desktop-status-actions button:last-child').click();
    assert.equal(w.document.querySelector('#researchQuestion').value, '保留未发送问题');
    w.eval(readFileSync(join(buildDir, 'ui/desktop.js'), 'utf8'));
    assert.equal(w.document.querySelectorAll('#desktopStatusDialog').length, 1);
    assert.equal(w.document.querySelectorAll('.desktop-status-button').length, 1);
    w.document.querySelector('#openSettings').click();
    assert.equal(w.document.querySelector('#settings').hasAttribute('open'), true);
    assert.ok(!requests.some(x => x.includes('/api/account/')));
    w.document.querySelector('#closeSettings').click();
    w.location.hash = '#library'; await until(() => w.document.body.dataset.view === 'library');
    assert.equal(w.document.querySelector('#content.research-page'), null);
    assert.equal(w.document.querySelector('.desktop-status-button'), null);
    w.location.hash = '#subscriptions'; await until(() => w.document.body.dataset.view === 'subscriptions' && w.document.querySelector('.desktop-status-button'));
    assert.equal(w.document.querySelectorAll('.desktop-status-button').length, 1);
    assert.deepEqual(errors, []);
  } finally { dom.window.close(); await server.close(); rmSync(directory, {recursive: true, force: true}); }
});
