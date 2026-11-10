import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Miniflare} from 'miniflare';
import {emptyState} from '../lib/pkm.mjs';
import {readWorkspace, writeWorkspace} from '../lib/workspace-store.mjs';
import {beginWorkspaceOperation, endWorkspaceOperation} from '../lib/workspace-operations.mjs';
import {storeAttachment, moveAttachment} from '../lib/attachment-storage.mjs';
import {trashAttachment} from '../lib/attachment-trash.mjs';
import {purgeTrash} from '../lib/trash-purge.mjs';

const item = id => ({id, title: id, type: 'article', authors: '', date: '', doi: '', url: '', abstract: '', note: '', tags: [], collectionIds: [], links: [], attachments: [], versions: []});

test('local Cloudflare D1/R2 preserve attachment and workspace transactions through their full lifecycle', async t => {
  const runtime = new Miniflare({
    modules: true, script: 'export default {fetch() {return new Response(null, {status: 204});}}',
    compatibilityDate: '2026-05-15', d1Databases: ['DB'], r2Buckets: ['BUCKET'],
    cf: false, port: 0
  });
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database('DB'), bucket = await runtime.getR2Bucket('BUCKET');
  for (const name of ['0000_lame_annihilus.sql', '0005_workspace_purge.sql']) {
    const sql = await readFile(new URL(`../drizzle/${name}`, import.meta.url), 'utf8');
    await db.batch(sql.split('--> statement-breakpoint').filter(value => value.trim()).map(value => db.prepare(value)));
  }
  const owner = 'storage-integration';
  let operation = await beginWorkspaceOperation(db, owner);
  const state = {...emptyState(), items: [item('source'), item('target')]};
  let current = await writeWorkspace(db, owner, state, 0, operation);
  const bytes = new TextEncoder().encode('exact attachment bytes');
  current = await storeAttachment({db, bucket, owner, operation, current, itemId: 'source', bytes, name: 'test.txt'});
  const attachmentId = current.attachment.id;
  let row = await db.prepare('SELECT * FROM attachments WHERE id=?').bind(attachmentId).first();
  assert.equal(row.item_id, 'source');
  assert.deepEqual(new Uint8Array(await (await bucket.get(row.object_key)).arrayBuffer()), bytes);
  assert.equal((await readWorkspace(db, owner)).revision, 2);

  const stale = structuredClone(current);
  current = await moveAttachment({db, owner, operation, current, input: {
    revision: current.revision, fromItemId: 'source', toItemId: 'target', attachmentId
  }});
  assert.equal(current.revision, 3);
  await assert.rejects(moveAttachment({db, owner, operation, current: stale, input: {
    revision: stale.revision, fromItemId: 'source', toItemId: 'target', attachmentId
  }}), {status: 409});
  row = await db.prepare('SELECT * FROM attachments WHERE id=?').bind(attachmentId).first();
  assert.equal(row.item_id, 'target');
  assert.equal((await readWorkspace(db, owner)).state.items.find(value => value.id === 'target').attachments[0].id, attachmentId);

  await assert.rejects(storeAttachment({db, bucket, owner, operation, current: stale, itemId: 'source', bytes, name: 'stale.txt'}), {status: 409});
  assert.equal((await bucket.list()).objects.length, 1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM attachments').first()).n, 1);

  const otherOperation = await beginWorkspaceOperation(db, owner);
  const competing = await Promise.allSettled([
    writeWorkspace(db, owner, current.state, current.revision, operation),
    writeWorkspace(db, owner, current.state, current.revision, otherOperation)
  ]);
  assert.equal(competing.filter(value => value.status === 'fulfilled').length, 1);
  assert.equal(competing.filter(value => value.status === 'rejected').length, 1);
  await endWorkspaceOperation(db, otherOperation);
  current = await readWorkspace(db, owner);

  current = await trashAttachment({db, owner, operation, current, input: {
    revision: current.revision, itemId: 'target', attachmentId
  }});
  const trashedItemId = current.trashedItemId;
  assert.ok(current.state.items.find(value => value.id === trashedItemId).deletedAt);
  current = await purgeTrash({db, bucket, owner, operation, current, input: {
    revision: current.revision, itemIds: [trashedItemId], confirmed: true
  }});
  assert.equal(current.complete, true);
  assert.equal(current.cleanupPending, 0);
  assert.equal((await bucket.list()).objects.length, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM attachments').first()).n, 0);
  await endWorkspaceOperation(db, operation);

  operation = await beginWorkspaceOperation(db, 'isolated-owner');
  await writeWorkspace(db, 'isolated-owner', emptyState(), 0, operation);
  assert.equal((await readWorkspace(db, owner)).revision, current.revision);
  assert.equal((await readWorkspace(db, 'isolated-owner')).revision, 1);
  await endWorkspaceOperation(db, operation);
});
