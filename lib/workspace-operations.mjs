const fail=(message,status=409,extra={})=>{throw Object.assign(new Error(message),{status,...extra})};
async function ensure(db,owner){await db.prepare('INSERT OR IGNORE INTO workspace_guards(owner,epoch,blocked) VALUES(?,0,0)').bind(owner).run();}
export async function beginWorkspaceOperation(db,owner){
 await ensure(db,owner);const id=crypto.randomUUID();
 const operation=await db.prepare('INSERT INTO workspace_operations(id,owner,epoch,started_at) SELECT ?,owner,epoch,? FROM workspace_guards WHERE owner=? AND blocked=0 RETURNING id,owner,epoch').bind(id,Date.now(),owner).first();
 if(!operation)fail('资料暂时不可写入，请联系维护者核实状态',409,{code:'workspace_purging'});
 return operation;
}
export async function assertWorkspaceOperation(db,operation){
 if(!operation)fail('写入缺少操作上下文',409);
 const row=await db.prepare('SELECT o.id FROM workspace_operations o JOIN workspace_guards g ON g.owner=o.owner AND g.epoch=o.epoch WHERE o.id=? AND o.owner=? AND o.epoch=? AND g.blocked=0').bind(operation.id,operation.owner,operation.epoch).first();
 if(!row)fail('资料版本已变化，本次旧操作未保存',409,{code:'workspace_purging'});
}
export async function endWorkspaceOperation(db,operation){
 if(!operation)return;
 try{await db.prepare('DELETE FROM workspace_operations WHERE id=? AND owner=?').bind(operation.id,operation.owner).run();}
 catch{console.error('Workspace operation cleanup failed',{operationId:operation.id});}
}

