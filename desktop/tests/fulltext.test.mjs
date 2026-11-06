import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readdirSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {Script} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {createFulltextService, createFulltextFetch, fulltextCandidate} from '../src/fulltext.mjs';
import {createPublicFetch} from '../src/network.mjs';
import {openLocalStorage} from '../src/storage.mjs';
import {emptyState} from '../../lib/pkm.mjs';
import {startLocalServer} from '../src/server.mjs';
import {inspect as inspectAttachment} from '../../ui/attachment-preview.mjs';
import {extractPDF} from '../../lib/ai-attachments.mjs';

const nativeFetch = globalThis.fetch;
// A valid one-page text PDF, not merely a magic-header stand-in.
const PDF = (() => {
  const content = 'BT /F1 12 Tf 40 140 Td (KnowHow local open-access fixture) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let source = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(source)); source += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(source);
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.slice(1).map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(source);
})();
const paper = () => ({id: 'paper', title: 'Paper', doi: '', arxiv: '1706.03762', type: 'preprint', authors: '', date: '', url: '', abstract: '', note: 'keep this note', tags: [], collectionIds: [], links: [], attachments: [], versions: [], ai: {status: 'success', result: {question: 'Keep prior AI'}}});
const payload = extra => ({itemId: 'paper', requestId: 'request-12345', candidate: {arxiv: '1706.03762', title: 'Attention paper'}, ...extra});
const request = (input = payload(), path = '/api/identifiers/attach', signal) => new Request('http://127.0.0.1:3000' + path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(input), signal});
const json = async response => ({status: response.status, ...await response.json()});
// API hydration competes with parallel builds and subprocess tests on CI.
// Keep every predicate/assertion, with a monotonic five-second deadline.
const until = async predicate => { const deadline = performance.now() + 5000; while (performance.now() < deadline) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); } assert.ok(predicate(), 'condition timed out'); };
async function fixture(options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'knowhow-fulltext-'));
  let storage = openLocalStorage(directory, resolve(import.meta.dirname, '../../drizzle'));
  const state = emptyState(); state.items.push(paper()); state.notes = [];
  await storage.DB.prepare('INSERT INTO workspaces(owner,payload,revision,updated_at) VALUES(?,?,?,?)').bind('local-device', JSON.stringify(state), 1, new Date().toISOString()).run();
  let service = await createFulltextService({storage, fetchImpl: async () => new Response(PDF), ...options});
  return {directory, get storage() { return storage; }, get service() { return service; },
    async state() { const row = await storage.DB.prepare('SELECT * FROM workspaces WHERE owner=?').bind('local-device').first(); return {state: JSON.parse(row.payload), revision: row.revision}; },
    async mutate(mutator) { const row = await this.state(); mutator(row.state); await storage.DB.prepare('UPDATE workspaces SET payload=?, revision=revision+1 WHERE owner=?').bind(JSON.stringify(row.state), 'local-device').run(); },
    async restart() { await service.close(); storage.close(); storage = openLocalStorage(directory, resolve(import.meta.dirname, '../../drizzle')); service = await createFulltextService({storage, ...options}); },
    async close() { await service.close(); storage.close(); rmSync(directory, {recursive: true, force: true}); },
  };
}

test('normalizes identifiers but never trusts arbitrary renderer pdfUrl, OA flag or credentials', () => {
  const candidate = fulltextCandidate({doi: 'https://doi.org/10.1234/ABC', pdfUrl: 'https://evil.invalid/file', oa: true, authorization: 'secret'});
  assert.equal(candidate.doi, '10.1234/abc'); assert.equal(candidate.pdfUrl, undefined); assert.equal(candidate.authorization, undefined);
  for (const input of [{pdfUrl: 'https://example.org/paper.pdf', oa: true}, {arxiv: '../../admin'}, {doi: 'garbage'}, {pmcid: 'PMC1?x=1'}, []]) assert.throws(() => fulltextCandidate(input));
  assert.equal(fulltextCandidate({arxiv: 'hep-th/9901001v2'}).arxiv, 'hep-th/9901001v2');
});

test('metadata and PDF redirects use public fetch per hop and strip ambient credentials', async () => {
  const calls = []; let cancelled = 0;
  const fetch = createFulltextFetch({fetchImpl: async (url, init) => {
    calls.push({url, init});
    return calls.length === 1 ? new Response(new ReadableStream({cancel() { cancelled++; }}), {status: 302, headers: {location: 'https://cdn.publisher.org/file.pdf?api_key=private'}}) : new Response(PDF);
  }});
  const response = await fetch('https://publisher.org/old?api_key=private', {headers: {cookie: 'session=private', Authorization: 'Bearer private', 'X-Api-Key': 'private'}, redirect: 'follow'});
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PDF);
  assert.equal(calls.length, 2); assert.equal(cancelled, 1);
  assert.equal(calls[1].url, 'https://cdn.publisher.org/file.pdf');
  for (const call of calls) { assert.equal(call.init.redirect, 'manual'); assert.equal(call.init.credentials, 'omit'); assert.deepEqual(Object.keys(call.init.headers).sort(), ['Accept', 'User-Agent']); }
});

test('redirect private DNS, HTTP downgrade, credentials and loops stay blocked', async () => {
  for (const location of ['http://public.org/a.pdf', 'https://user:pass@public.org/a.pdf', 'https://private.publisher.org/a.pdf', 'https://publisher.org/start']) {
    let requests = 0;
    const guarded = createPublicFetch({lookup: async host => [{address: host === 'private.publisher.org' ? '127.0.0.1' : '93.184.216.34', family: 4}], request(options, callback) {
      requests++; assert.equal(options.rejectUnauthorized, true);
      const req = new EventEmitter(); req.destroy = () => {}; req.end = () => queueMicrotask(() => {
        const res = new PassThrough(); Object.assign(res, {statusCode: 302, statusMessage: 'Found', rawHeaders: ['location', location]}); callback(res); res.end();
      }); return req;
    }});
    await assert.rejects(createFulltextFetch({fetchImpl: guarded})('https://publisher.org/start'));
    assert.equal(requests, 1, location);
  }
});

test('real OA resolver follows public arXiv redirects, stores bytes, invalidates old AI, deduplicates and survives restart', async () => {
  const calls = [];
  const f = await fixture({fetchImpl: async url => { calls.push(url); return url.endsWith('.pdf') ? new Response(null, {status: 302, headers: {location: '/pdf/1706.03762'}}) : new Response(PDF, {headers: {'content-disposition': "attachment; filename*=UTF-8''%E8%AE%BA%E6%96%87.pdf"}}); }});
  try {
    const result = await json(await f.service.handle(request()));
    assert.equal(result.status, 200); assert.equal(result.attached, true); assert.equal(result.existing, false);
    assert.equal(result.revision, 2); assert.equal(result.attachment.name, '论文.pdf');
    assert.equal(result.state.items[0].note, 'keep this note'); assert.equal(result.state.items[0].ai.status, 'stale'); assert.equal(result.state.items[0].aiHistory.length, 1);
    const row = await f.storage.DB.prepare('SELECT * FROM attachments WHERE id=?').bind(result.attachment.id).first();
    assert.deepEqual(Buffer.from(await (await f.storage.BUCKET.get(row.object_key)).arrayBuffer()), PDF);
    assert.equal(calls.length, 2);
    const repeat = await json(await f.service.handle(request())); assert.equal(repeat.existing, true); assert.equal(repeat.attachment.id, result.attachment.id); assert.equal(calls.length, 2);
    await f.restart();
    const restarted = await json(await f.service.handle(request())); assert.equal(restarted.existing, true); assert.equal(restarted.attachment.id, result.attachment.id); assert.equal(calls.length, 2);
    assert.equal(readdirSync(join(f.directory, 'attachments')).length, 1);
  } finally { await f.close(); }
});

test('real DOI resolver follows metadata redirects to a public PMC OA PDF rather than trusting a supplied URL', async () => {
  const calls = [];
  const f = await fixture({fetchImpl: async value => {
    const url = new URL(value); calls.push(url.href);
    if (url.hostname === 'www.ebi.ac.uk' && url.pathname.endsWith('/search')) return new Response(null, {status: 302, headers: {location: '/metadata-final'}});
    if (url.hostname === 'www.ebi.ac.uk') return Response.json({resultList: {result: [{doi: '10.1371/journal.pone.0000308', pmcid: 'PMC1234', isOpenAccess: 'Y', hasPDF: 'Y'}]}});
    if (url.hostname === 'pmc-oa-opendata.s3.amazonaws.com') return url.search ? new Response('<ListBucketResult><Contents><Key>PMC1234.1/paper.pdf</Key></Contents></ListBucketResult>') : new Response(PDF);
    if (url.hostname === 'api.crossref.org') return Response.json({message: {}});
    throw Error('unexpected fixture request: ' + url.href);
  }});
  try {
    const result = await json(await f.service.handle(request(payload({candidate: {doi: '10.1371/journal.pone.0000308', pdfUrl: 'https://untrusted.invalid/private.pdf', title: 'CON'}}))));
    assert.equal(result.attached, true); assert.equal(result.attachment.name, 'paper-CON.pdf');
    assert.ok(calls.some(value => value === 'https://www.ebi.ac.uk/metadata-final'));
    assert.ok(calls.some(value => value === 'https://pmc-oa-opendata.s3.amazonaws.com/PMC1234.1/paper.pdf'));
    assert.ok(!calls.some(value => value.includes('untrusted.invalid')));
  } finally { await f.close(); }
});

test('repeated clicks are bounded, cancelling aborts network and leaves no local records or objects', async () => {
  let started = false, aborted = false;
  const f = await fixture({fetchImpl: async (_url, init) => { started = true; return new Promise((_, reject) => init.signal.addEventListener('abort', () => { aborted = true; reject(init.signal.reason); }, {once: true})); }});
  try {
    const pending = f.service.handle(request()); await until(() => started);
    assert.equal((await json(await f.service.handle(request()))).code, 'busy');
    assert.equal((await json(await f.service.handle(request(payload({requestId: 'different-123'}), '/api/desktop/fulltext/cancel')))).cancelled, false);
    assert.equal((await json(await f.service.handle(request(payload(), '/api/desktop/fulltext/cancel')))).cancelled, true);
    assert.equal((await json(await pending)).cancelled, true); assert.equal(aborted, true);
    assert.equal((await f.state()).revision, 1); assert.equal((await f.storage.DB.prepare('SELECT * FROM attachments').all()).results.length, 0);
    assert.equal((await f.storage.DB.prepare('SELECT * FROM workspace_operations').all()).results.length, 0);
    assert.deepEqual(readdirSync(join(f.directory, 'attachments')), []);
    assert.equal((await json(await f.service.handle(request(payload(), '/api/desktop/fulltext/cancel')))).code, 'not_running');
  } finally { await f.close(); }
});

test('disconnect, timeout and service shutdown cancel work without saving a late PDF', async () => {
  for (const action of ['disconnect', 'timeout', 'close']) {
    let started = false;
    const f = await fixture({timeoutMs: action === 'timeout' ? 25 : 1000, fetchImpl: async (_url, init) => { started = true; return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), {once: true})); }});
    try {
      const controller = new AbortController(); const pending = f.service.handle(request(payload(), undefined, controller.signal)); await until(() => started);
      if (action === 'disconnect') controller.abort();
      if (action === 'close') await f.service.close();
      const result = await json(await pending);
      assert.equal(result.code, action === 'timeout' ? 'timeout' : 'cancelled'); assert.equal((await f.state()).revision, 1);
    } finally { await f.close(); }
  }
});

test('network blocked, closed access, HTML and oversized PDF have truthful failures and never attach', async () => {
  for (const [options, input, code] of [
    [{fetchImpl: async () => { throw new TypeError('Public HTTPS request failed'); }}, payload({candidate: {doi: '10.1234/test'}}), 'network_unavailable'],
    [{fetchImpl: async () => Response.json({results: [], resultList: {result: []}, message: {}})}, payload({candidate: {doi: '10.1234/test'}}), 'not_open_access'],
    [{fetchImpl: async () => new Response('<html>Sign in</html>', {headers: {'content-type': 'text/html'}})}, payload(), 'download_failed'],
    [{download: async () => ({bytes: new Uint8Array(20 * 1024 * 1024 + 1), filename: 'too-big.pdf'})}, payload(), 'too_large'],
  ]) {
    const f = await fixture(options);
    try { const result = await json(await f.service.handle(request(input))); assert.equal(result.attached, false); assert.equal(result.code, code); assert.equal((await f.state()).revision, 1); assert.deepEqual(readdirSync(join(f.directory, 'attachments')), []); }
    finally { await f.close(); }
  }
});

test('independent edits made during download are merged without overwriting notes', async () => {
  let finish;
  const f = await fixture({download: () => new Promise(resolve => { finish = resolve; })});
  try {
    const pending = f.service.handle(request()); await until(() => finish);
    await f.mutate(state => { state.items[0].note = 'edit while downloading'; state.notes.push({id: 'new', body: 'another note'}); });
    finish({bytes: PDF, filename: 'paper.pdf'});
    const result = await json(await pending); assert.equal(result.attached, true); assert.equal(result.revision, 3); assert.equal(result.state.items[0].note, 'edit while downloading'); assert.equal(result.state.notes[0].body, 'another note');
  } finally { await f.close(); }
});

test('changed identity, deletion and purge guard reject stale downloads without touching user data', async () => {
  for (const action of ['identity', 'delete', 'purge']) {
    let finish;
    const f = await fixture({download: () => new Promise(resolve => { finish = resolve; })});
    try {
      const pending = f.service.handle(request()); await until(() => finish);
      if (action === 'purge') await f.storage.DB.prepare('UPDATE workspace_guards SET epoch=epoch+1,blocked=1 WHERE owner=?').bind('local-device').run();
      else await f.mutate(state => { if (action === 'identity') state.items[0].arxiv = '2303.08774'; else state.items[0].deletedAt = new Date().toISOString(); });
      finish({bytes: PDF, filename: 'paper.pdf'});
      const result = await json(await pending); assert.equal(result.attached, false); assert.equal((await f.state()).state.items[0].attachments.length, 0); assert.deepEqual(readdirSync(join(f.directory, 'attachments')), []);
    } finally { await f.close(); }
  }
});

test('revision race at blob persistence is rolled back without orphan rows, files or overwritten state', async () => {
  const f = await fixture({download: async () => ({bytes: PDF, filename: 'paper.pdf'})});
  try {
    const put = f.storage.BUCKET.put.bind(f.storage.BUCKET);
    f.storage.BUCKET.put = async (...args) => { await put(...args); await f.mutate(state => { state.items[0].note = 'last-millisecond edit'; }); };
    const result = await json(await f.service.handle(request())); assert.equal(result.code, 'workspace_changed');
    assert.equal((await f.state()).state.items[0].note, 'last-millisecond edit'); assert.equal((await f.state()).state.items[0].attachments.length, 0);
    assert.equal((await f.storage.DB.prepare('SELECT * FROM attachments').all()).results.length, 0); assert.deepEqual(readdirSync(join(f.directory, 'attachments')), []);
  } finally { await f.close(); }
});

test('manual identical PDFs deduplicate and missing downloaded objects can be repaired without deleting records', async () => {
  const f = await fixture();
  try {
    const first = await json(await f.service.handle(request()));
    await f.storage.DB.prepare('DELETE FROM desktop_fulltext').run();
    const manualDuplicate = await json(await f.service.handle(request())); assert.equal(manualDuplicate.existing, true); assert.equal(manualDuplicate.attachment.id, first.attachment.id);
    const row = await f.storage.DB.prepare('SELECT * FROM attachments WHERE id=?').bind(first.attachment.id).first(); await f.storage.BUCKET.delete(row.object_key);
    const repaired = await json(await f.service.handle(request())); assert.equal(repaired.attached, true); assert.equal(repaired.existing, false); assert.notEqual(repaired.attachment.id, first.attachment.id);
    assert.equal(repaired.state.items[0].attachments.length, 2); assert.ok(await f.storage.DB.prepare('SELECT * FROM attachments WHERE id=?').bind(first.attachment.id).first());
  } finally { await f.close(); }
});

test('invalid routes, verbs, oversized JSON, missing items and wrong local identity fail closed', async () => {
  const f = await fixture();
  try {
    assert.equal(await f.service.handle(new Request('http://localhost/other')), null);
    assert.equal((await f.service.handle(new Request('http://localhost/api/identifiers/attach'))).status, 405);
    assert.equal((await f.service.handle(request(payload({candidate: {title: 'x'.repeat(7000)}})))).status, 400);
    assert.equal((await f.service.handle(request(payload({itemId: 'missing'})))).status, 404);
    assert.equal((await f.service.handle(request(payload({requestId: 'bad'})))).status, 400);
    const wrongOwner = request(); wrongOwner.headers.set('x-pkm-user', 'another-person'); assert.equal((await f.service.handle(wrongOwner)).status, 409);
  } finally { await f.close(); }
});

test('desktop overlay supports existing-item download, repeated clicks, cancellation and retry', async () => {
  const {JSDOM} = await import('jsdom');
  const dom = new JSDOM('<body><div id="libraryAttachmentSection"></div></body>', {runScripts: 'outside-only', url: 'http://127.0.0.1:3000'});
  const w = dom.window; Object.defineProperty(w, 'crypto', {value: webcrypto});
  const notices = [], requests = []; let complete;
  const state = {items: [paper()]}; w.seed = state; w.notices = notices;
  w.apiFixture = async (path, options) => {
    requests.push({path, options});
    if (path.endsWith('/cancel')) { complete({attached: false, cancelled: true, reason: '已取消全文下载'}); return {cancelled: true}; }
    if (path === '/api/state') return {state, revision: 2};
    return new Promise(resolve => { complete = resolve; });
  };
  const bootstrap = `let state=seed,selected='paper',revision=1,busy=false,sessionExpired=false,sessionUser={id:'local-device'}; const libraryDrafts=new Map(); function lock(value){busy=value;document.querySelectorAll('button').forEach(button=>button.disabled=value)} function notify(message){notices.push(message)} function render(){document.querySelector('#libraryAttachmentSection').replaceChildren();} function api(...args){return apiFixture(...args)} async function saveLibraryDraft(){return true} function attachIdentifierPdf(){throw Error('upstream must be overridden')}`;
  const script = readFileSync(resolve(import.meta.dirname, '../ui/desktop-fulltext.js'), 'utf8');
  try {
    new Script(bootstrap).runInContext(dom.getInternalVMContext()); new Script(script).runInContext(dom.getInternalVMContext());
    new Script(script).runInContext(dom.getInternalVMContext()); assert.equal(w.document.querySelectorAll('#desktopFulltextProgress').length, 1);
    const button = w.document.querySelector('#desktopDownloadFulltext'); assert.ok(button); button.click(); button.click(); await until(() => complete);
    assert.equal(requests.length, 1); assert.equal(w.document.querySelector('#desktopFulltextProgress').hidden, false); assert.equal(w.document.querySelector('#desktopFulltextProgress button').disabled, false);
    w.document.querySelector('#desktopFulltextProgress button').click(); await until(() => notices.includes('已取消全文下载'));
    assert.equal(w.document.querySelector('#desktopFulltextProgress').hidden, true); assert.equal(w.document.querySelector('#desktopDownloadFulltext').disabled, false);
    complete = null; w.document.querySelector('#desktopDownloadFulltext').click(); await until(() => complete);
    const attachment = {id: 'pdf-id', name: 'paper.pdf'}; state.items[0].attachments.push(attachment);
    complete({attached: true, existing: false, state, revision: 2, attachment}); await until(() => notices.some(value => value.includes('全文已保存到本机')));
    assert.equal(w.document.querySelector('#desktopFulltextProgress').hidden, true);
    assert.equal(requests.filter(value => value.path === '/api/identifiers/attach').length, 2); assert.ok(requests.some(value => value.path === '/api/state'));
  } finally { dom.window.close(); }
});

test('built desktop server and unchanged library UI download, expose local preview/download, deduplicate and persist across restart', async () => {
  const {JSDOM, VirtualConsole} = await import('jsdom');
  const directory = mkdtempSync(join(tmpdir(), 'knowhow-fulltext-integration-')), buildDir = resolve(import.meta.dirname, '../build');
  let networkCalls = 0;
  const fetchImpl = async url => { networkCalls++; assert.equal(String(url), 'https://arxiv.org/pdf/1706.03762.pdf'); return new Response(PDF, {headers: {'content-type': 'application/pdf'}}); };
  let server, dom;
  const call = (path, options = {}) => nativeFetch(server.origin + path, {...options, headers: {...options.headers, 'x-knowhow-desktop': server.token, origin: server.origin}});
  try {
    server = await startLocalServer({dataDir: directory, buildDir, fetchImpl});
    assert.equal((await nativeFetch(server.origin + '/api/identifiers/attach', {method: 'POST', body: JSON.stringify(payload())})).status, 401);
    assert.equal((await nativeFetch(server.origin + '/api/desktop/fulltext/cancel', {method: 'POST', headers: {'x-knowhow-desktop': server.token, origin: 'https://evil.invalid'}, body: JSON.stringify(payload())})).status, 403);
    const current = await (await call('/api/state')).json(); current.state.items.push({...paper(), ai: {status: 'not_connected'}});
    const saved = await call('/api/state', {method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify(current)}); assert.equal(saved.status, 200, await saved.text());
    const errors = [], log = new VirtualConsole(); log.on('jsdomError', error => { if (!/window.scrollTo/.test(error.message)) errors.push(error.message); });
    const html = readFileSync(join(buildDir, 'ui/index.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
    dom = new JSDOM(html, {url: server.origin + '/#library', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: log});
    const w = dom.window; Object.defineProperty(w, 'crypto', {value: webcrypto});
    Object.assign(w, {structuredClone, TextEncoder, TextDecoder, AbortController, AbortSignal, Request, Response, Headers, ResizeObserver: class {observe() {} disconnect() {}}, matchMedia: () => ({matches: false, addEventListener() {}, removeEventListener() {}}), scrollTo() {}, confirm: () => false});
    w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
    w.fetch = (path, options = {}) => call(path, options);
    for (const name of ['app.js', 'desktop-fulltext.js', 'desktop.js']) new Script(readFileSync(join(buildDir, 'ui', name), 'utf8'), {filename: name}).runInContext(dom.getInternalVMContext());
    await until(() => w.eval('Boolean(state?.items?.some(item => item.id === "paper"))')); w.eval('selected="paper";render()');
    await until(() => w.document.querySelector('#desktopDownloadFulltext')); w.document.querySelector('#desktopDownloadFulltext').click();
    await until(() => w.document.querySelector('#libraryAttachmentSection a[href^="/api/attachments/"]'));
    const link = w.document.querySelector('#libraryAttachmentSection a[href^="/api/attachments/"]');
    const path = link.getAttribute('href'), attachmentId = decodeURIComponent(path.split('/').at(-1));
    assert.match(link.download, /\.pdf$/i); assert.ok([...w.document.querySelectorAll('#libraryAttachmentSection button')].some(button => button.textContent === '预览'));
    const opened = []; w.previewAttachment = attachment => { opened.push(attachment.id); };
    [...w.document.querySelectorAll('#libraryAttachmentSection button')].find(button => button.textContent === '预览').click(); assert.deepEqual(opened, [attachmentId]);
    const file = await call(path); const bytes = new Uint8Array(await file.arrayBuffer());
    assert.deepEqual(Buffer.from(bytes), PDF); assert.deepEqual(inspectAttachment(bytes, link.download), {type: 'pdf'});
    const extracted = await extractPDF(bytes); assert.equal(extracted.pages, 1); assert.match(extracted.text, /KnowHow local open-access fixture/);
    assert.equal(networkCalls, 1); await until(() => !w.document.querySelector('#desktopDownloadFulltext').disabled); w.document.querySelector('#desktopDownloadFulltext').click();
    await until(() => !w.document.querySelector('#desktopFulltextProgress').hidden); await until(() => w.document.querySelector('#desktopFulltextProgress').hidden);
    assert.equal(networkCalls, 1); assert.equal((await (await call('/api/state')).json()).state.items[0].attachments.length, 1);
    dom.window.close(); dom = null; await server.close(); server = await startLocalServer({dataDir: directory, buildDir, fetchImpl});
    assert.deepEqual(Buffer.from(await (await call(path)).arrayBuffer()), PDF);
    const repeat = await (await call('/api/identifiers/attach', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(payload())})).json();
    assert.equal(repeat.existing, true); assert.equal(repeat.attachment.id, attachmentId); assert.equal(networkCalls, 1); assert.deepEqual(errors, []);
  } finally { dom?.window.close(); await server?.close(); rmSync(directory, {recursive: true, force: true}); }
});
