import { invalidateAI } from './ai-result.mjs';
import { validate } from './pkm.mjs';
import { assertWorkspaceOperation } from './workspace-operations.mjs';
import { writeWorkspace, writeWorkspaceWithMutation } from './workspace-store.mjs';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
const insertAttachment = (db, row, predicate = 'changes()=1', args = []) => db.prepare(`
  INSERT INTO attachments(id,owner,item_id,object_key,name,size,mime,created_at)
  SELECT ?,?,?,?,?,?,?,? WHERE ${predicate}
`).bind(row.id, row.owner, row.itemId, row.key, row.name, row.size, row.mime, row.createdAt, ...args);

async function discardUnpublishedObject(db, bucket, row, operation) {
  // A rejected batch response can still follow a committed transaction. Never
  // delete its object, nor guess when the verification read also fails.
  try {
    const stored = await db.prepare('SELECT id FROM attachments WHERE object_key=?').bind(row.key).first();
    if (stored) return;
    try { await bucket.delete(row.key); }
    catch {
      // Existing revoked rows are the durable queue used by trash cleanup.
      await insertAttachment(db, {...row, itemId: ''}, `EXISTS (
        SELECT 1 FROM workspace_operations o
        JOIN workspace_guards g ON g.owner=o.owner AND g.epoch=o.epoch
        WHERE o.id=? AND o.owner=? AND o.epoch=? AND g.blocked=0
      )`, [operation.id, row.owner, operation.epoch]).run();
    }
  } catch { /* Preserve the original failure and any object of uncertain status. */ }
}

export async function storeAttachment({db, bucket, owner, operation, current, itemId, bytes, name, mime = 'application/octet-stream', validateState = false}) {
  const next = structuredClone(current.state);
  const item = next.items.find(candidate => candidate.id === itemId);
  if (!item) fail('条目不存在', 404);
  const id = crypto.randomUUID(), createdAt = new Date().toISOString();
  const attachment = {id, name, size: bytes.byteLength, mime, createdAt};
  const row = {...attachment, owner, itemId, key: `${encodeURIComponent(owner)}/${id}`};
  const prior = structuredClone(item);
  item.attachments = item.attachments || [];
  item.attachments.push(attachment);
  invalidateAI(prior, item, createdAt);
  const state = validateState ? validate(next) : next;
  await assertWorkspaceOperation(db, operation);
  try {
    await bucket.put(row.key, bytes, {httpMetadata: {contentType: mime}});
    const saved = await writeWorkspaceWithMutation(db, owner, state, current.revision, operation, {
      mutation: insertAttachment(db, row),
    });
    return {...saved, attachment};
  } catch (error) {
    await discardUnpublishedObject(db, bucket, row, operation);
    throw error;
  }
}

export async function moveAttachment({db, owner, operation, current, input}) {
  if (input.revision !== current.revision) fail('资料库已变化，请刷新后重试', 409);
  const next = structuredClone(current.state);
  const from = next.items.find(item => item.id === input.fromItemId);
  const to = next.items.find(item => item.id === input.toItemId);
  if (!from || !to || to.deletedAt) fail('条目不存在', 404);
  if (from === to) fail('附件已在该条目中');
  const index = (from.attachments || []).findIndex(attachment => attachment.id === input.attachmentId);
  if (index < 0) fail('附件不存在', 404);
  const now = new Date().toISOString(), priorFrom = structuredClone(from), priorTo = structuredClone(to);
  const [attachment] = from.attachments.splice(index, 1);
  to.attachments = to.attachments || [];
  to.attachments.push(attachment);
  invalidateAI(priorFrom, from, now);
  invalidateAI(priorTo, to, now);
  const state = validate(next);
  if (attachment.kind === 'link') return {...await writeWorkspace(db, owner, state, current.revision, operation), attachment};
  const condition = {
    sql: 'EXISTS (SELECT 1 FROM attachments WHERE id=? AND owner=? AND item_id=?)',
    args: [attachment.id, owner, from.id],
  };
  const stored = await db.prepare(`SELECT 1 AS present WHERE ${condition.sql}`).bind(...condition.args).first();
  if (!stored) fail('附件记录与资料库不一致，请刷新后重试', 409);
  const saved = await writeWorkspaceWithMutation(db, owner, state, current.revision, operation, {
    condition,
    mutation: db.prepare('UPDATE attachments SET item_id=? WHERE id=? AND owner=? AND item_id=? AND changes()=1')
      .bind(to.id, attachment.id, owner, from.id),
  });
  return {...saved, attachment};
}
