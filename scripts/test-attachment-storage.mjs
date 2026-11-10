import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sqliteD1, mockBucket} from './test-support/sqlite-d1.mjs';
import {emptyState, createLinkedAttachment} from '../lib/pkm.mjs';
import {beginWorkspaceOperation, endWorkspaceOperation} from '../lib/workspace-operations.mjs';
import {readWorkspace, writeWorkspace} from '../lib/workspace-store.mjs';
import {storeAttachment, moveAttachment} from '../lib/attachment-storage.mjs';
import {trashAttachment} from '../lib/attachment-trash.mjs';
import {purgeTrash, pendingTrashCleanup} from '../lib/trash-purge.mjs';

const owner = 'alice@example.test';
const bytes = new Uint8Array([37, 80, 68, 70]);
const item = (id, attachments = []) => ({id, title: id, type: 'journal-article', attachments: structuredClone(attachments)});
const attachment = {id: 'original', name: 'original.pdf', size: 4, mime: 'application/pdf', createdAt: '2026-11-10T00:00:00.000Z'};
const conflict = {message: '资料库已在其他页面更新，请刷新后重试，未覆盖任何云端数据', status: 409};

async function fixture(t, {revision = 1, stored = false, shared = false} = {}) {
  const {db, sql} = sqliteD1(t), bucket = mockBucket();
  const operation = await beginWorkspaceOperation(db, owner);
  const state = {...emptyState(), items: [item('from', stored ? [attachment] : []), item('to'), item('other', shared ? [attachment] : [])]};
  if (revision) await writeWorkspace(db, owner, state, 0, operation);
  const current = {state, revision};
  if (stored) {
    const key = `${encodeURIComponent(owner)}/original`;
    sql.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?,?)').run(attachment.id, owner, 'from', key, attachment.name, 4, attachment.mime, attachment.createdAt);
    bucket.objects.set(key, bytes);
  }
  return {db, sql, bucket, owner, operation, current};
}
const upload = context => storeAttachment({...context, itemId: 'from', bytes, name: 'uploaded.pdf', mime: 'application/pdf'});
const move = (context, toItemId = 'to') => moveAttachment({...context, input: {revision: context.current.revision, fromItemId: 'from', toItemId, attachmentId: 'original'}});
const records = sql => sql.prepare('SELECT * FROM attachments ORDER BY id').all().map(row => ({...row}));

for (const revision of [0, 1]) {
  test(`upload commits workspace revision ${revision + 1} and metadata together`, async t => {
    const context = await fixture(t, {revision});
    const original = structuredClone(context.current);
    const saved = await upload(context);
    assert.deepEqual(await readWorkspace(context.db, owner), {state: saved.state, revision: revision + 1});
    assert.deepEqual(context.current, original);
    const [record] = records(context.sql);
    assert.equal(record.item_id, 'from');
    assert.equal(record.id, saved.attachment.id);
    assert.deepEqual(context.bucket.objects.get(record.object_key), bytes);
  });
}

test('concurrent uploads keep only the winning metadata, workspace and object', async t => {
  const context = await fixture(t);
  const operation = await beginWorkspaceOperation(context.db, owner);
  const results = await Promise.allSettled([upload(context), upload({...context, operation})]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.message, conflict.message);
  const saved = await readWorkspace(context.db, owner), rows = records(context.sql);
  assert.equal(saved.revision, 2);
  assert.equal(rows.length, 1);
  assert.deepEqual(saved.state.items[0].attachments.map(value => value.id), rows.map(row => row.id));
  assert.equal(context.bucket.objects.size, 1);
  assert.equal(context.bucket.deleted.length, 1);
});

for (const mutation of ['blocked', 'epoch', 'ended']) {
  test(`upload cannot publish after operation is ${mutation} during R2 upload`, async t => {
    const context = await fixture(t);
    context.bucket.afterPut = async () => {
      if (mutation === 'ended') await endWorkspaceOperation(context.db, context.operation);
      else context.sql.exec(`UPDATE workspace_guards SET ${mutation === 'blocked' ? 'blocked=1' : 'epoch=epoch+1'}`);
    };
    await assert.rejects(upload(context), {status: 409, code: 'workspace_purging'});
    assert.deepEqual(await readWorkspace(context.db, owner), context.current);
    assert.equal(records(context.sql).length, 0);
    assert.equal(context.bucket.objects.size, 0);
  });
}

test('metadata SQL failure rolls back uploaded workspace and cleans R2', async t => {
  const context = await fixture(t);
  context.db.failBatchAt = 1;
  await assert.rejects(upload(context), /injected transaction failure/);
  assert.deepEqual(await readWorkspace(context.db, owner), context.current);
  assert.equal(records(context.sql).length, 0);
  assert.equal(context.bucket.objects.size, 0);
});

test('lost commit response preserves the saved upload and its object', async t => {
  const context = await fixture(t);
  context.db.afterBatch = () => { throw new Error('response lost'); };
  await assert.rejects(upload(context), /response lost/);
  const saved = await readWorkspace(context.db, owner), [record] = records(context.sql);
  assert.equal(saved.revision, 2);
  assert.equal(saved.state.items[0].attachments[0].id, record.id);
  assert.ok(context.bucket.objects.has(record.object_key));
  assert.deepEqual(context.bucket.deleted, []);
});

test('failed verification read does not delete an object after a lost commit response', async t => {
  const context = await fixture(t);
  context.db.afterBatch = () => {
    context.db.beforeFirst = statement => { if (statement.query.startsWith('SELECT id FROM attachments')) throw new Error('read unavailable'); };
    throw new Error('response lost');
  };
  await assert.rejects(upload(context), /response lost/);
  assert.equal(context.bucket.objects.size, 1);
  assert.equal(context.bucket.deleted.length, 0);
  assert.equal(records(context.sql).length, 1);
});

test('R2 put failure after storing bytes cleans the unreferenced object', async t => {
  const context = await fixture(t);
  context.bucket.afterPut = () => { throw new Error('put response lost'); };
  await assert.rejects(upload(context), /put response lost/);
  assert.deepEqual(await readWorkspace(context.db, owner), context.current);
  assert.equal(context.bucket.objects.size, 0);
});

test('cleanup failure retains a revoked record and original error, then trash retry removes it', async t => {
  const context = await fixture(t);
  context.db.failBatchAt = 1;
  context.bucket.deleteError = new Error('R2 unavailable');
  await assert.rejects(upload(context), /injected transaction failure/);
  assert.equal(await pendingTrashCleanup(context.db, owner), 1);
  assert.equal(records(context.sql)[0].item_id, '');
  context.bucket.deleteError = null;
  const result = await purgeTrash({...context, input: {confirmed: true, revision: 1, itemIds: []}});
  assert.equal(result.complete, true);
  assert.equal(result.cleanupPending, 0);
  assert.equal(context.bucket.objects.size, 0);
  assert.equal(records(context.sql).length, 0);
});

test('concurrent moves keep the winning assignment without compensation overwrites', async t => {
  const context = await fixture(t, {stored: true});
  const operation = await beginWorkspaceOperation(context.db, owner);
  const before = structuredClone(context.current);
  const results = await Promise.allSettled([move(context), move({...context, operation}, 'other')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.message, conflict.message);
  assert.deepEqual(context.current, before);
  const saved = await readWorkspace(context.db, owner), [record] = records(context.sql);
  assert.equal(saved.revision, 2);
  assert.equal(saved.state.items.find(value => value.attachments.length).id, record.item_id);
  assert.equal(context.bucket.objects.size, 1);
});

test('metadata move failure rolls back workspace and assignment', async t => {
  const context = await fixture(t, {stored: true}), before = records(context.sql);
  context.db.failBatchAt = 1;
  await assert.rejects(move(context), /injected transaction failure/);
  assert.deepEqual(await readWorkspace(context.db, owner), context.current);
  assert.deepEqual(records(context.sql), before);
});

test('move validates its metadata prerequisite again inside the transaction', async t => {
  const context = await fixture(t, {stored: true});
  context.db.beforeBatch = () => context.sql.exec("UPDATE attachments SET item_id='other'");
  await assert.rejects(move(context), conflict);
  assert.deepEqual(await readWorkspace(context.db, owner), context.current);
  assert.equal(records(context.sql)[0].item_id, 'other');
});

test('guard changes immediately before a move batch leave both tables untouched', async t => {
  const context = await fixture(t, {stored: true}), before = records(context.sql);
  context.db.beforeBatch = () => context.sql.exec('UPDATE workspace_guards SET blocked=1');
  await assert.rejects(move(context), {status: 409, code: 'workspace_purging'});
  assert.deepEqual(await readWorkspace(context.db, owner), context.current);
  assert.deepEqual(records(context.sql), before);
});

test('lost move response preserves the committed assignment', async t => {
  const context = await fixture(t, {stored: true});
  context.db.afterBatch = () => { throw new Error('response lost'); };
  await assert.rejects(move(context), /response lost/);
  assert.equal(records(context.sql)[0].item_id, 'to');
  assert.equal((await readWorkspace(context.db, owner)).state.items[1].attachments[0].id, 'original');
});

test('link moves need no object metadata', async t => {
  const context = await fixture(t);
  context.current.state.items[0].attachments.push(createLinkedAttachment({id: 'original', name: 'source', url: 'https://example.test/paper'}));
  context.current = await writeWorkspace(context.db, owner, context.current.state, 1, context.operation);
  const saved = await move(context);
  assert.equal(saved.state.items[1].attachments[0].kind, 'link');
  assert.equal(records(context.sql).length, 0);
});

test('shared trash creates a separate reference, purge retains the surviving object', async t => {
  const context = await fixture(t, {stored: true, shared: true});
  const trashed = await trashAttachment({...context, input: {revision: 1, itemId: 'from', attachmentId: 'original'}});
  assert.notEqual(trashed.attachmentId, 'original');
  assert.equal(records(context.sql).length, 2);
  assert.equal(records(context.sql).find(row => row.id === 'original').item_id, 'other');
  const result = await purgeTrash({...context, current: trashed, input: {confirmed: true, revision: 2, itemIds: [trashed.trashedItemId]}});
  assert.equal(result.complete, true);
  assert.equal(records(context.sql).length, 1);
  assert.equal(context.bucket.objects.size, 1);
  assert.deepEqual(context.bucket.deleted, []);
});

for (const action of ['trash', 'purge']) {
  test(`${action} SQL failure rolls back workspace and metadata`, async t => {
    const context = await fixture(t, {stored: true}), before = records(context.sql);
    if (action === 'purge') {
      context.current.state.items[0].deletedAt = '2026-11-10T00:00:00.000Z';
      context.current = await writeWorkspace(context.db, owner, context.current.state, 1, context.operation);
    }
    context.db.failBatchAt = 1;
    await assert.rejects(action === 'trash'
      ? trashAttachment({...context, input: {revision: 1, itemId: 'from', attachmentId: 'original'}})
      : purgeTrash({...context, input: {confirmed: true, revision: 2, itemIds: ['from']}}), {status: 503});
    assert.deepEqual(await readWorkspace(context.db, owner), context.current);
    assert.deepEqual(records(context.sql), before);
    assert.equal(context.bucket.objects.size, 1);
  });
}

test('failed object cleanup cannot recreate attachment metadata after a purge invalidates its operation', async t => {
  const context = await fixture(t);
  context.bucket.afterPut = () => context.sql.exec('UPDATE workspace_guards SET epoch=epoch+1');
  context.bucket.deleteError = new Error('R2 unavailable');
  await assert.rejects(upload(context), {status: 409, code: 'workspace_purging'});
  assert.deepEqual(await readWorkspace(context.db, owner), context.current);
  assert.equal(records(context.sql).length, 0);
});

for (const action of ['upload', 'move']) {
  test(`SQLite rejects ${action} metadata and the whole D1 batch rolls back`, async t => {
    const context = await fixture(t, {stored: action === 'move'}), before = records(context.sql);
    context.sql.exec(`CREATE TRIGGER fail_metadata BEFORE ${action === 'upload' ? 'INSERT' : 'UPDATE'} ON attachments
      BEGIN SELECT RAISE(ABORT, 'metadata rejected'); END`);
    await assert.rejects(action === 'upload' ? upload(context) : move(context), /metadata rejected/);
    assert.deepEqual(await readWorkspace(context.db, owner), context.current);
    assert.deepEqual(records(context.sql), before);
    assert.equal(context.bucket.objects.size, action === 'upload' ? 0 : 1);
  });
}

test('missing move metadata retains the existing error and never changes the workspace', async t => {
  const context = await fixture(t, {stored: true});
  context.sql.exec('DELETE FROM attachments');
  await assert.rejects(move(context), {message: '附件记录与资料库不一致，请刷新后重试', status: 409});
  assert.deepEqual(await readWorkspace(context.db, owner), context.current);
});
