// Permanent trash deletion has a durable two-phase boundary: an atomic D1
// commit revokes references first; R2 cleanup can then be retried after failure.
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
export async function pendingTrashCleanup(db,owner){
 const row=await db.prepare("SELECT COUNT(*) AS count FROM attachments WHERE owner=? AND item_id=''").bind(owner).first();
 return Number(row?.count||0);
}
export async function purgeTrash({db,bucket,owner,operation,current,input}){
 if(input.confirmed!==true)fail('请确认彻底删除条目及其不再共用的附件');
 if(!Number.isInteger(input.revision)||input.revision!==current.revision)fail('资料库已变化，请刷新后重试',409);
 if(!Array.isArray(input.itemIds)||input.itemIds.length>10000||input.itemIds.some(id=>typeof id!=='string'||!id.trim()||id.length>200)||new Set(input.itemIds).size!==input.itemIds.length)fail('删除条目列表无效');
 if(!operation||operation.owner!==owner)fail('缺少资料库操作上下文',409);
 const selected=new Set(input.itemIds),byId=new Map(current.state.items.map(item=>[item.id,item]));
 for(const id of selected){const item=byId.get(id);if(!item||!item.deletedAt)fail('只能彻底删除当前回收站中的条目',409)}
 let saved=current;
 if(selected.size){
  const next=structuredClone(current.state);next.items=next.items.filter(item=>!selected.has(item.id));
  const survivors=new Map();for(const item of next.items)for(const a of item.attachments||[])if(a.kind!=='link'&&!survivors.has(a.id))survivors.set(a.id,item.id);
  const selectedAttachments=new Set();for(const id of selected)for(const a of byId.get(id).attachments||[])if(a.kind!=='link')selectedAttachments.add(a.id);
  const rows=(await db.prepare('SELECT id,item_id FROM attachments WHERE owner=?').bind(owner).all()).results;
  const assignments=rows.filter(row=>row.item_id!==''&&(selected.has(row.item_id)||selectedAttachments.has(row.id))).map(row=>({id:row.id,itemId:survivors.get(row.id)||''}));
  // No other mutation may be in flight when references are revoked. Both
  // statements run in one D1 transaction, so no new lease can interleave.
  // Unlike a persistent exclusive flag, a crash cannot leave the owner locked.
  const guard=`EXISTS (SELECT 1 FROM workspaces WHERE owner=? AND revision=?) AND EXISTS (SELECT 1 FROM workspace_guards WHERE owner=? AND epoch=? AND blocked=0) AND EXISTS (SELECT 1 FROM workspace_operations WHERE owner=? AND id=? AND epoch=?) AND NOT EXISTS (SELECT 1 FROM workspace_operations WHERE owner=? AND id<>?)`;
  const args=[owner,current.revision,owner,operation.epoch,owner,operation.id,operation.epoch,owner,operation.id];
  let result;try{result=await db.batch([
   db.prepare(`UPDATE attachments SET item_id=(SELECT json_extract(value,'$.itemId') FROM json_each(?) WHERE json_extract(value,'$.id')=attachments.id) WHERE owner=? AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND ${guard}`).bind(JSON.stringify(assignments),owner,JSON.stringify(assignments),...args),
   db.prepare(`UPDATE workspaces SET payload=?,revision=revision+1,updated_at=? WHERE owner=? AND ${guard}`).bind(JSON.stringify(next),new Date().toISOString(),owner,...args),
  ]);}catch{fail('删除结果暂时无法核实，请刷新资料库后查看回收站及附件清理状态，勿重复提交原选择',503)}
  if(result[1].meta.changes!==1)fail('资料库正在更新，请等待其他操作完成并刷新后重试；未删除任何附件',409);
  saved={state:next,revision:current.revision+1};
 }
 // Empty itemIds retries only already revoked, previously confirmed files.
 // Never follow linked attachment URLs, or accept object keys from a client.
 let cleanupPending;
 try{
  const rows=(await db.prepare("SELECT id,object_key FROM attachments WHERE owner=? AND item_id='' LIMIT 100").bind(owner).all()).results;
  for(const row of rows){
   try{
    if(!row.object_key.startsWith(encodeURIComponent(owner)+'/'))continue;
    // Protect shared object keys even in legacy/corrupt rows, including every
    // other owner's rows. Pending references of this owner need no bytes.
    const shared=await db.prepare("SELECT COUNT(*) AS count FROM attachments WHERE object_key=? AND (owner<>? OR item_id<>'')").bind(row.object_key,owner).first();
    if(!shared.count)await bucket.delete(row.object_key);
    await db.prepare("DELETE FROM attachments WHERE id=? AND owner=? AND item_id='' AND object_key=?").bind(row.id,owner,row.object_key).run();
   }catch{/* Keep the revoked row as a durable retry record. */}
  }
  cleanupPending=await pendingTrashCleanup(db,owner);
 }catch{cleanupPending=null}
 return {...saved,complete:cleanupPending===0,cleanupPending,...(cleanupPending!==0?{warning:'条目已移除，但附件清理尚未完成。请在回收站重试附件清理。'}:{})};
}
