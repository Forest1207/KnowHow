import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {emptyState} from '../lib/pkm.mjs';
import {stageCandidates} from '../lib/discovery.mjs';
import {createAPI, item, members, origin, pdfFixture} from './test-support/api-runtime.mjs';

test('real API authenticates local fixture identities and enforces account, owner, and origin boundaries', async t => {
  const api = await createAPI(t);
  assert.equal((await api.json('/api/state', {as: null}, 401)).code, 'authentication_required');
  assert.equal((await api.json('/api/state', {as: 'uninvited-local-subject'}, 403)).code, 'invitation_required');
  assert.equal((await api.json('/api/state', {as: 'inactive'}, 403)).code, 'invitation_required');
  const session = await api.json('/api/session');
  assert.equal(session.user.id, members.alice.id);
  assert.equal(session.user.method, 'chatgpt');
  assert.equal((await api.json('/api/state', {headers: {'x-pkm-user': members.bob.id}}, 409)).code, 'account_changed');
  await api.json('/api/invitations', {as: 'bob'}, 403);
  assert.deepEqual((await api.json('/api/invitations')).invitations, []);
  await api.json('/api/owner/bootstrap', {method: 'POST', json: {confirmed: true}}, 404);
  await api.json('/api/auth/sign-up/email', {method: 'POST', json: {}}, 404);

  for (const headers of [
    {origin: ''}, {origin: 'https://unrelated.example.test'},
    {origin, 'sec-fetch-site': 'cross-site'},
  ]) {
    await api.json('/api/state', {method: 'PUT', json: {state: emptyState(), revision: 0}, headers}, 403);
  }
  await api.json('/api/state', {method: 'PUT', headers: {'x-pkm-user': members.bob.id},
    json: {state: emptyState(), revision: 0}}, 409);
  assert.equal((await api.json('/api/state')).revision, 0);
  assert.equal((await api.json('/api/state', {as: 'bob'})).revision, 0);
  assert.equal((await api.db.prepare('SELECT COUNT(*) AS n FROM workspaces').first()).n, 0);
  await api.idle();
});

test('owner invitation routes reject stale-account headers before reading or changing invitations', async t => {
  const api = await createAPI(t);
  const id = 'local-pending-invitation';
  await api.db.prepare(`INSERT INTO invitations(id,token_hash,email,created_at,expires_at,created_by)
    VALUES(?,?,?,?,?,?)`).bind(id, 'synthetic-local-unused-hash', 'local-invitee@example.test',
  Date.now(), Date.now() + 3600000, members.alice.id).run();
  const headers = {'x-pkm-user': members.bob.id};
  const requests = [
    ['/api/invitations', {headers}],
    ['/api/invitations', {method: 'POST', headers, json: {email: 'another-local-invitee@example.test', confirmed: true}}],
    ['/api/invitations/revoke', {method: 'POST', headers, json: {id}}],
  ];
  const statuses = [];
  for (const [path, options] of requests) {
    const response = await api.request(path, options);
    statuses.push(response.status);
    await response.arrayBuffer();
  }
  const count = (await api.db.prepare('SELECT COUNT(*) AS n FROM invitations').first()).n;
  const revoked = (await api.db.prepare('SELECT revoked_at FROM invitations WHERE id=?').bind(id).first()).revoked_at !== null;
  const attempts = (await api.db.prepare('SELECT COUNT(*) AS n FROM auth_attempts').first()).n;
  assert.deepEqual({statuses, count, revoked, attempts}, {statuses: [409, 409, 409], count: 1, revoked: false, attempts: 0});
  await api.idle();
});

test('state and collections use owner-scoped CAS and release operations after rejected or malformed writes', async t => {
  const api = await createAPI(t);
  const state = {...emptyState(), items: [item('source'), item('target')]};
  let current = await api.json('/api/state', {method: 'PUT', json: {state, revision: 0}});
  assert.equal(current.revision, 1);
  const stale = structuredClone(current);
  current = await api.json('/api/collections/operate', {method: 'POST',
    json: {command: 'create', name: 'Local collection', revision: current.revision}});
  const collection = current.state.collections.find(value => value.name === 'Local collection');
  assert.ok(collection?.id);
  await api.json('/api/collections/operate', {method: 'POST',
    json: {command: 'rename', id: collection.id, name: 'Stale name', revision: stale.revision}}, 409);
  await api.json('/api/state', {method: 'PUT', json: stale}, 409);
  await api.json('/api/collections/operate', {as: 'bob', method: 'POST',
    json: {command: 'rename', id: collection.id, name: 'Other owner', revision: 0}}, 404);
  await api.json('/api/collections/operate', {method: 'POST',
    json: {command: 'delete', id: collection.id, revision: current.revision}}, 400);
  await api.json('/api/state', {method: 'PUT', body: '{"revision":',
    headers: {'content-type': 'application/json'}}, 400);
  await api.json('/api/state', {method: 'PUT', json: []}, 400);
  await api.json('/api/state', {method: 'PUT', json: {state, revision: -1}}, 400);
  await api.json('/api/missing-route', {method: 'POST', json: {}}, 404);
  assert.equal((await api.json('/api/state')).revision, current.revision);
  assert.equal((await api.json('/api/state', {as: 'bob'})).revision, 0);
  await api.idle();

  const concurrent = await Promise.all(['first', 'second'].map(id =>
    api.request('/api/state', {method: 'PUT', json: {...current, state: {...current.state,
      notes: [{id, body: id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'}]}}})));
  assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
  const winner = await concurrent.find(response => response.status === 200).json();
  current = await api.json('/api/state');
  assert.equal(current.revision, winner.revision);
  assert.deepEqual(current.state.notes, winner.state.notes);
  await api.idle();

  await api.db.prepare('UPDATE workspace_guards SET blocked=1 WHERE owner=?').bind(members.alice.id).run();
  assert.equal((await api.json('/api/state', {method: 'PUT', json: current}, 409)).code, 'workspace_purging');
  assert.equal((await api.json('/api/state')).revision, current.revision);
  await api.idle();
});

test('discovery import uses only the authenticated owner’s stored candidates and server-controlled metadata', async t => {
  const api = await createAPI(t);
  const state = emptyState();
  stageCandidates(state, [{DOI: '10.1234/local-fixture', title: ['Synthetic local paper'],
    abstract: 'A local fixture abstract', type: 'journal-article',
    published: {'date-parts': [[2026, 1, 1]]}}],
  {id: 'local-subscription', query: 'local', fromDate: '2026-01-01'}, '2026-11-10T00:00:00.000Z');
  await api.seedWorkspace('alice', state);
  const candidate = state.discovery.candidates[0];
  await api.json('/api/discovery/import', {as: 'bob', method: 'POST',
    json: {candidateIds: [candidate.id], revision: 0}}, 409);
  assert.deepEqual((await api.json('/api/discovery', {as: 'bob'})).candidates, []);
  let current = await api.json('/api/discovery/import', {method: 'POST',
    json: {candidateIds: [candidate.id], revision: 1, title: 'Client tampering'}});
  assert.deepEqual(current.result, {added: 1, skipped: 0});
  assert.equal(current.state.items[0].title, candidate.title);
  assert.equal(current.state.items[0].provenance.source, 'Crossref');
  assert.deepEqual(current.state.discovery.candidates, []);
  await api.json('/api/discovery/import', {method: 'POST',
    json: {candidateIds: [candidate.id], revision: 1}}, 409);
  await api.json('/api/discovery/import', {method: 'POST',
    json: {candidateIds: [candidate.id], revision: current.revision}}, 409);

  const edited = structuredClone(current.state);
  edited.items[0].provenance = {source: 'forged'};
  edited.items[0].attachments = [{id: 'forged', name: 'forged.txt', size: 2, mime: 'text/plain', createdAt: '2026-01-01T00:00:00.000Z'}];
  edited.discovery = {candidates: [candidate]};
  edited.runs = [{id: 'forged', status: 'success'}];
  current = await api.json('/api/state', {method: 'PUT', json: {state: edited, revision: current.revision}});
  assert.equal(current.state.items[0].provenance.source, 'Crossref');
  assert.deepEqual(current.state.items[0].attachments, []);
  assert.deepEqual(current.state.discovery.candidates, []);
  assert.deepEqual(current.state.runs, []);
  assert.equal((await api.json('/api/state', {as: 'bob'})).revision, 0);
  await api.idle();
});

test('attachment HTTP lifecycle preserves bytes, ownership, revision conflicts, and trash recovery', async t => {
  const api = await createAPI(t);
  let current = await api.json('/api/state', {method: 'PUT',
    json: {state: {...emptyState(), items: [item('source'), item('target')]}, revision: 0}});
  const bytes = new TextEncoder().encode('Synthetic local attachment bytes\n');
  current = await api.json('/api/attachments?itemId=source', {method: 'POST', body: bytes,
    headers: {'x-filename': encodeURIComponent('研究.txt')}});
  const attachment = current.attachment;
  const downloaded = await api.request(`/api/attachments/${attachment.id}`);
  assert.equal(downloaded.status, 200);
  assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()), bytes);
  assert.equal(downloaded.headers.get('content-length'), String(bytes.byteLength));
  assert.equal(downloaded.headers.get('content-type'), 'application/octet-stream');
  assert.match(downloaded.headers.get('content-disposition'), /filename\*=UTF-8''%E7/);
  assert.equal(downloaded.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  await api.json(`/api/attachments/${attachment.id}`, {as: null}, 401);
  await api.json(`/api/attachments/${attachment.id}`, {as: 'bob'}, 404);
  await api.json('/api/attachments/move', {as: 'bob', method: 'POST',
    json: {fromItemId: 'source', toItemId: 'target', attachmentId: attachment.id, revision: 0}}, 404);
  const omitted = structuredClone(current.state);
  omitted.items = omitted.items.filter(value => value.id !== 'source');
  await api.json('/api/state', {method: 'PUT', json: {state: omitted, revision: current.revision}}, 409);
  const priorRevision = current.revision;
  current = await api.json('/api/attachments/move', {method: 'POST',
    json: {fromItemId: 'source', toItemId: 'target', attachmentId: attachment.id, revision: priorRevision}});
  await api.json('/api/attachments/move', {method: 'POST',
    json: {fromItemId: 'source', toItemId: 'target', attachmentId: attachment.id, revision: priorRevision}}, 409);
  assert.equal((await api.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind(attachment.id).first()).item_id, 'target');
  current = await api.json('/api/attachments/delete', {method: 'POST',
    json: {itemId: 'target', attachmentId: attachment.id, revision: current.revision}});
  const trashId = current.trashedItemId;
  assert.ok(current.state.items.find(value => value.id === trashId).deletedAt);
  assert.equal((await api.request(`/api/attachments/${attachment.id}`)).status, 200);

  const restored = structuredClone(current.state);
  delete restored.items.find(value => value.id === trashId).deletedAt;
  current = await api.json('/api/state', {method: 'PUT', json: {state: restored, revision: current.revision}});
  await api.json('/api/trash/purge', {method: 'POST',
    json: {itemIds: [trashId], revision: current.revision, confirmed: true}}, 409);
  current = await api.json('/api/attachments/delete', {method: 'POST',
    json: {itemId: trashId, attachmentId: attachment.id, revision: current.revision}});
  await api.json('/api/trash/purge', {method: 'POST',
    json: {itemIds: [trashId], revision: current.revision}}, 400);
  const purgeRevision = current.revision;
  current = await api.json('/api/trash/purge', {method: 'POST',
    json: {itemIds: [trashId], revision: purgeRevision, confirmed: true}});
  assert.equal(current.complete, true);
  assert.equal(current.cleanupPending, 0);
  await api.json('/api/trash/purge', {method: 'POST',
    json: {itemIds: [trashId], revision: purgeRevision, confirmed: true}}, 409);
  await api.json(`/api/attachments/${attachment.id}`, {}, 404);
  assert.equal((await api.bucket.list()).objects.length, 0);
  assert.equal((await api.db.prepare('SELECT COUNT(*) AS n FROM attachments').first()).n, 0);
  await api.idle();
});

test('failed uploads leave no partial state, metadata, R2 objects, or operation leases and can be retried', async t => {
  const api = await createAPI(t);
  await api.json('/api/files', {method: 'POST', body: ''}, 400);
  await api.json('/api/files', {method: 'POST', body: 'fixture', headers: {'x-filename': '%broken'}}, 400);
  await api.json('/api/files?collectionId=missing', {method: 'POST', body: 'fixture'}, 400);
  assert.equal((await api.json('/api/state')).revision, 0);
  await api.idle();

  // A real local D1 failure after R2 upload exercises transaction compensation.
  await api.db.prepare(`CREATE TRIGGER reject_attachment_fixture BEFORE INSERT ON attachments
    BEGIN SELECT RAISE(ABORT, 'synthetic local attachment failure'); END`).run();
  await api.json('/api/files', {method: 'POST', body: 'fixture', headers: {'x-filename': 'local.txt'}}, 500);
  assert.equal((await api.json('/api/state')).revision, 0);
  assert.equal((await api.db.prepare('SELECT COUNT(*) AS n FROM attachments').first()).n, 0);
  assert.equal((await api.bucket.list()).objects.length, 0);
  await api.idle();
  await api.db.prepare('DROP TRIGGER reject_attachment_fixture').run();

  const saved = await api.json('/api/files', {method: 'POST', body: 'fixture', headers: {'x-filename': 'local.txt'}});
  assert.equal(saved.revision, 1);
  assert.equal(saved.state.items.length, 1);
  assert.equal(saved.state.items[0].type, 'attachment');
  assert.equal((await api.bucket.list()).objects.length, 1);
  assert.equal((await api.db.prepare('SELECT COUNT(*) AS n FROM attachments').first()).n, 1);
  await api.idle();
});

test('interrupted upload streams release their lease without publishing partial bytes', {timeout: 30000}, async t => {
  const api = await createAPI(t);
  let controller;
  const body = new ReadableStream({start(value) {
    controller = value;
    controller.enqueue(new TextEncoder().encode('partial local bytes'));
  }});
  const pending = api.request('/api/files', {method: 'POST', body, duplex: 'half',
    headers: {'x-filename': 'interrupted.txt'}}).then(
    response => ({response}), error => ({error}));
  let started = false;
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await api.db.prepare('SELECT COUNT(*) AS n FROM workspace_operations').first()).n === 1) {
        started = true;
        break;
      }
      await delay(10);
    }
  } finally {
    controller.error(new Error('synthetic local upload interruption'));
  }
  assert.equal(started, true, 'the request must reach the real API before interrupting its stream');
  const result = await pending;
  if (result.response) assert.equal(result.response.status, 500);
  else assert.ok(result.error);
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await api.db.prepare('SELECT COUNT(*) AS n FROM workspace_operations').first()).n === 0) break;
    await delay(10);
  }
  await api.idle();
  assert.equal((await api.json('/api/state')).revision, 0);
  assert.equal((await api.db.prepare('SELECT COUNT(*) AS n FROM attachments').first()).n, 0);
  assert.equal((await api.bucket.list()).objects.length, 0);
  assert.equal((await api.json('/api/files', {method: 'POST', body: 'complete local bytes'})).revision, 1);
  await api.idle();
});

test('file-text reading is authenticated, bounded, transient, and does not invoke a model', async t => {
  const api = await createAPI(t);
  const input = {method: 'POST', body: '# Local fixture\n\nA synthetic research excerpt.',
    headers: {'x-filename': encodeURIComponent('本地笔记.md')}};
  await api.json('/api/research/file-text', {...input, as: null}, 401);
  await api.json('/api/research/file-text', {...input,
    headers: {...input.headers, 'x-pkm-user': members.bob.id}}, 409);
  const result = await api.json('/api/research/file-text', input);
  assert.equal(result.name, '本地笔记.md');
  assert.equal(result.text, input.body);
  assert.equal(result.truncated, false);
  const pdf = pdfFixture();
  const extracted = await api.json('/api/research/file-text', {...input, body: pdf.bytes,
    headers: {'x-filename': 'synthetic-local.pdf'}});
  assert.equal(extracted.text, pdf.text);
  assert.equal(extracted.truncated, false);
  const long = await api.json('/api/research/file-text', {...input, body: 'x'.repeat(12001)});
  assert.equal(long.text.length, 12000);
  assert.equal(long.truncated, true);
  await api.json('/api/research/file-text', {...input, body: new Uint8Array([255, 254, 253])}, 400);
  await api.json('/api/research/file-text', {...input, body: ''}, 400);
  await api.json('/api/research/file-text', {...input, headers: {'x-filename': '%broken'}}, 400);
  assert.equal((await api.json('/api/state')).revision, 0);
  assert.equal((await api.bucket.list()).objects.length, 0);
  await api.idle();
});
