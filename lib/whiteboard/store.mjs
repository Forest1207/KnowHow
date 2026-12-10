import {fail,isId,validateScene,sanitizeElements,mergeElements,cleanAppState,digest} from './model.mjs';
export async function access(db,id,member,write=false){
 const board=await db.prepare(`SELECT b.*, CASE WHEN b.owner=? THEN 'owner' ELSE p.role END AS role FROM whiteboards b LEFT JOIN whiteboard_members p ON p.board_id=b.id AND p.member_id=? WHERE b.id=? AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=1)`).bind(member,member,id,member).first();
 if(!board?.role)fail('画布不存在或未获授权',404);if(write&&board.role==='viewer')fail('此画布仅允许查看',403);return board;
}
export const publicBoard=b=>({id:b.id,title:b.title,role:b.role,revision:b.revision,shared:!!b.shared,aclVersion:b.acl_version,legacyScope:b.role==='owner'?b.legacy_scope:null});
export async function readScene(db,id,member){const b=await access(db,id,member);return {...publicBoard(b),scene:JSON.parse(b.scene)}}
export async function applyDelta(db,id,member,input,{privateOnly=false}={}){
 if(!isId(input?.requestId)||!Array.isArray(input.elements))fail('画布保存请求无效');const hash=await digest(input),remote=sanitizeElements(input.elements);
 for(let attempt=0;attempt<4;attempt++){
  const b=await access(db,id,member,true);
  if(privateOnly&&b.shared)fail('画布已共享，请重试保存',409);
  const receipt=await db.prepare('SELECT digest,member_id FROM whiteboard_receipts WHERE board_id=? AND request_id=?').bind(id,input.requestId).first();
  if(receipt){if(receipt.digest!==hash||receipt.member_id!==member)fail('保存标识已用于其他操作',409);return {...publicBoard(b),scene:JSON.parse(b.scene),replayed:true}}
  for(const [table,values,message,status] of [
   ['whiteboard_bindings',remote.map(e=>e.customData?.bindingId).filter(Boolean),'研究关联不属于此画布',403],
   ['whiteboard_assets',remote.filter(e=>e.type==='image'&&e.fileId&&!e.isDeleted).map(e=>e.fileId),'请先上传画布图片',409]
  ]){const ids=[...new Set(values)];for(let i=0;i<ids.length;i+=50){const batch=ids.slice(i,i+50),rows=await db.prepare(`SELECT id FROM ${table} WHERE board_id=? AND id IN (${batch.map(()=>'?').join(',')})`).bind(id,...batch).all();if(rows.results.length!==batch.length)fail(message,status)}}

  const old=JSON.parse(b.scene),scene=validateScene({elements:mergeElements(old.elements,remote),appState:input.appState&&input.baseRevision===b.revision?cleanAppState(input.appState):old.appState});
  const result=await db.batch([
   db.prepare(`UPDATE whiteboards SET scene=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND acl_version=? AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=1) AND (owner=? OR EXISTS(SELECT 1 FROM whiteboard_members WHERE board_id=? AND member_id=? AND role='editor'))`).bind(JSON.stringify(scene),Date.now(),id,b.revision,b.acl_version,member,member,id,member),
   db.prepare('INSERT INTO whiteboard_receipts(board_id,request_id,member_id,digest,revision) SELECT ?,?,?,?,? WHERE changes()=1').bind(id,input.requestId,member,hash,b.revision+1)
  ]);
  if(result[0].meta.changes===1)return {...publicBoard(b),revision:b.revision+1,scene};
 }
 fail('画布正在更新，草稿已保留，请重试',409);
}
export async function signTicket(secret,payload){if(typeof secret!=='string'||secret.length<32)fail('协作服务尚未配置',503);const data=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(payload)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(data));return data+'.'+btoa(String.fromCharCode(...new Uint8Array(sig))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')}
export async function verifyTicket(secret,token){try{if(!secret||typeof token!=='string'||token.length>3000)throw Error();const [data,sig,...rest]=token.split('.');if(rest.length)throw Error();const bytes=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);if(!await crypto.subtle.verify('HMAC',key,bytes(sig),new TextEncoder().encode(data)))throw Error();const payload=JSON.parse(new TextDecoder().decode(bytes(data)));if(!isId(payload.board)||!isId(payload.member)||!Number.isFinite(payload.exp)||payload.exp<Date.now()||payload.exp>Date.now()+120000)throw Error();return payload}catch{fail('协作连接票据无效或已过期',401)}}
