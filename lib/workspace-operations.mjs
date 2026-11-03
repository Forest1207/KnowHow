// Owner-scoped mutation leases and epochs; fail closed on invalidated operations.
const fail=(message,status=409,extra={})=>{throw Object.assign(new Error(message),{status,...extra})};
async function ensure(db,owner){await db.prepare('INSERT OR IGNORE INTO workspace_guards(owner,epoch,blocked) VALUES(?,0,0)').bind(owner).run();}
export async function beginWorkspaceOperation(db,owner){
 await ensure(db,owner);const id=crypto.randomUUID();
 const result=await db.prepare('INSERT INTO workspace_operations(id,owner,epoch,started_at) SELECT ?,owner,epoch,? FROM workspace_guards WHERE owner=? AND blocked=0').bind(id,Date.now(),owner).run();
 if(result.meta.changes!==1)fail('资料暂时不可写入，请联系维护者核实状态',409,{code:'workspace_purging'});
 return await db.prepare('SELECT id,owner,epoch FROM workspace_operations WHERE id=? AND owner=?').bind(id,owner).first();
}
export async function assertWorkspaceOperation(db,operation){
 if(!operation)fail('写入缺少操作上下文',409);
 const row=await db.prepare('SELECT epoch,blocked FROM workspace_guards WHERE owner=?').bind(operation.owner).first();
 if(!row||row.blocked||row.epoch!==operation.epoch)fail('资料版本已变化，本次旧操作未保存',409,{code:'workspace_purging'});
}
export async function endWorkspaceOperation(db,operation){if(operation)await db.prepare('DELETE FROM workspace_operations WHERE id=? AND owner=?').bind(operation.id,operation.owner).run();}
