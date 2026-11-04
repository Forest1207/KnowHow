import {validate} from './pkm.mjs';
import {invalidateAI} from './ai-result.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};

export async function trashAttachment({db,owner,operation,current,input}){
 if(!Number.isInteger(input.revision)||input.revision!==current.revision)fail('资料库已变化，请刷新后重试',409);
 if(!operation||operation.owner!==owner)fail('缺少资料库操作上下文',409);
 const next=structuredClone(current.state),item=next.items.find(x=>x.id===input.itemId);
 if(!item)fail('条目不存在',404);
 if(item.deletedAt)fail('附件已在回收站中',409);
 const index=(item.attachments||[]).findIndex(a=>a.id===input.attachmentId);
 if(index<0)fail('附件不存在',404);
 const attachment=item.attachments[index],originalId=attachment.id,now=new Date().toISOString();
 let trashedItem;
 if(item.type==='attachment'&&item.attachments.length===1){
  item.deletedAt=now;trashedItem=item;
 }else{
  const prior=structuredClone(item);
  item.attachments.splice(index,1);invalidateAI(prior,item,now);
  trashedItem={id:crypto.randomUUID(),title:attachment.name,type:'attachment',authors:'',date:'',doi:'',url:'',abstract:'',note:'',tags:[],collectionIds:[...(item.collectionIds||[])],links:[],versions:[],attachments:[attachment],deletedAt:now};
  next.items.unshift(trashedItem);
 }
 const stored=attachment.kind!=='link';
 let row,assignedItem,shared=false;
 if(stored){
  row=await db.prepare('SELECT * FROM attachments WHERE id=? AND owner=?').bind(originalId,owner).first();
  if(!row?.item_id||!current.state.items.some(x=>x.id===row.item_id&&(x.attachments||[]).some(a=>a.id===originalId&&a.kind!=='link')))fail('附件记录与资料库不一致',409);
  const remaining=next.items.filter(x=>x.id!==trashedItem.id&&(x.attachments||[]).some(a=>a.id===originalId&&a.kind!=='link'));
  assignedItem=remaining.find(x=>!x.deletedAt)?.id||remaining[0]?.id||trashedItem.id;
  shared=remaining.length>0;
  if(shared){const prior=structuredClone(trashedItem);attachment.id=crypto.randomUUID();if(trashedItem===item)invalidateAI(prior,trashedItem,now)}
 }
 const validated=validate(next);
 const guard=`EXISTS (SELECT 1 FROM workspaces WHERE owner=? AND revision=?) AND EXISTS (SELECT 1 FROM workspace_guards WHERE owner=? AND epoch=? AND blocked=0) AND EXISTS (SELECT 1 FROM workspace_operations WHERE owner=? AND id=? AND epoch=?) AND NOT EXISTS (SELECT 1 FROM workspace_operations WHERE owner=? AND id<>?)`;
 const args=[owner,current.revision,owner,operation.epoch,owner,operation.id,operation.epoch,owner,operation.id];
 const statements=[];
 if(stored)statements.push(db.prepare(`UPDATE attachments SET item_id=? WHERE id=? AND owner=? AND ${guard}`).bind(assignedItem,originalId,owner,...args));
 if(shared)statements.push(db.prepare(`INSERT INTO attachments(id,owner,item_id,object_key,name,size,mime,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`).bind(attachment.id,owner,trashedItem.id,row.object_key,row.name,row.size,row.mime,row.created_at,...args));
 statements.push(db.prepare(`UPDATE workspaces SET payload=?,revision=revision+1,updated_at=? WHERE owner=? AND ${guard}`).bind(JSON.stringify(validated),now,owner,...args));
 let result;try{result=await db.batch(statements)}catch{fail('移动结果暂时无法核实，请刷新回收站',503)}
 if(result.at(-1).meta.changes!==1)fail('资料库正在更新，请刷新后重试',409);
 return {state:validated,revision:current.revision+1,trashedItemId:trashedItem.id,attachmentId:attachment.id};
}
