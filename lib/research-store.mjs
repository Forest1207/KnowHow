// Persistent dialogue metadata and immutable branch turns. Search sessions remain TTL caches.
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status})};
const encode=JSON.stringify;
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v}
async function digest(v){v=canonical(JSON.parse(encode(v)));return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(encode(v))))].map(x=>x.toString(16).padStart(2,'0')).join('')}
function metadata(c){const {turns,branches,...m}=c;return {...m,temporary:false,expiresAt:null}}
export function branchPath(rows,leaf){const byId=new Map(rows.map(r=>[r.id,r])),out=[],seen=new Set();while(leaf){if(seen.has(leaf))fail('会话分支结构无效');seen.add(leaf);const r=byId.get(leaf);if(!r)fail('会话分支不存在',404);out.unshift(JSON.parse(r.payload));leaf=r.parent_id}return out}
export async function persistentRead(db,owner,id){
 let row=await db.prepare('SELECT * FROM research_conversations WHERE id=? AND owner=?').bind(id,owner).first();
 if(!row){await migrateConversation(db,owner,id);row=await db.prepare('SELECT * FROM research_conversations WHERE id=? AND owner=?').bind(id,owner).first()}
 if(!row)fail('对话不存在或无权访问',404);
 const rows=(await db.prepare('SELECT * FROM research_messages WHERE conversation_id=? AND owner=? ORDER BY created_at,id').bind(id,owner).all()).results;
 const conversation={...JSON.parse(row.metadata),turns:branchPath(rows,row.active_leaf)};
 return {conversation,payload:encode(conversation),etag:row.etag,rows};
}
export async function persistentCreate(db,owner,conversation){
 const c={...conversation,temporary:false,expiresAt:null};
 await db.prepare('INSERT OR IGNORE INTO research_conversations(id,owner,metadata,etag,title,project_id,active_leaf,created_at,updated_at) VALUES(?,?,?,?,?,?,NULL,?,?)')
 .bind(c.id,owner,encode(metadata(c)),await digest(c),c.title,c.projectBinding?.id||null,Date.parse(c.createdAt),Date.parse(c.updatedAt)).run();
 return persistentRead(db,owner,c.id);
}
export async function persistentSave(db,owner,c,previousPayload,guard,session=null){
 await guard();c.temporary=false;c.expiresAt=null;
 const previous=JSON.parse(previousPayload),oldHash=await digest(previous),hash=await digest(c),now=Date.now(),leaf=c.turns.at(-1)?.id||null;
 const queries=[db.prepare('UPDATE research_conversations SET metadata=?,etag=?,title=?,project_id=?,active_leaf=?,updated_at=? WHERE id=? AND owner=? AND etag=?')
  .bind(encode(metadata(c)),hash,c.title,c.projectBinding?.id||null,leaf,now,c.id,owner,oldHash)];
 const old=new Map(previous.turns.map(t=>[t.id,encode(t)]));
 for(let i=0;i<c.turns.length;i++){const turn=c.turns[i];if(old.get(turn.id)===encode(turn))continue;
 queries.push(db.prepare('INSERT INTO research_messages(id,conversation_id,owner,parent_id,request_id,payload,search_text,created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM research_conversations WHERE id=? AND owner=? AND etag=?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,search_text=excluded.search_text WHERE research_messages.owner=excluded.owner AND research_messages.conversation_id=excluded.conversation_id')
 .bind(turn.id,c.id,owner,c.turns[i-1]?.id||null,turn.requestId,encode(turn),turn.question+'\n'+(turn.answer?.text||''),Date.parse(turn.createdAt)||now,c.id,owner,hash));}
 if(session)queries.push(db.prepare('INSERT OR IGNORE INTO research_snapshots(id,owner,payload) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM research_conversations WHERE id=? AND owner=? AND etag=?)').bind(session.id,owner,encode(session),c.id,owner,hash));
 if(c.latestSessionId)queries.push(db.prepare('INSERT OR IGNORE INTO research_snapshots(id,owner,payload) SELECT id,owner,payload FROM research_sessions WHERE id=? AND owner=? AND EXISTS(SELECT 1 FROM research_conversations WHERE id=? AND owner=? AND etag=?)').bind(c.latestSessionId,owner,c.id,owner,hash));
 const results=await db.batch(queries);if(results[0].meta.changes!==1)fail('对话已更新，请读取最新版本');return encode(c);
}
export async function migrateConversation(db,owner,id){
 const row=await db.prepare('SELECT payload FROM research_sessions WHERE id=? AND owner=? AND expires_at>?').bind(id,owner,Date.now()).first();if(!row)return;
 let old;try{old=JSON.parse(row.payload)}catch{return}if(old?.kind!=='conversation')return;
 const c={...old,temporary:false,expiresAt:null},hash=await digest(c),now=Date.now();
 const queries=[db.prepare('INSERT OR IGNORE INTO research_conversations(id,owner,metadata,etag,title,project_id,active_leaf,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
 .bind(id,owner,encode(metadata(c)),hash,c.title,c.projectBinding?.id||null,c.turns.at(-1)?.id||null,Date.parse(c.createdAt)||now,Date.parse(c.updatedAt)||now)];
 for(let i=0;i<c.turns.length;i++){const t=c.turns[i];queries.push(db.prepare('INSERT OR IGNORE INTO research_messages(id,conversation_id,owner,parent_id,request_id,payload,search_text,created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM research_conversations WHERE id=? AND owner=? AND etag=?)')
 .bind(t.id,id,owner,c.turns[i-1]?.id||null,t.requestId,encode(t),t.question+'\n'+(t.answer?.text||''),Date.parse(t.createdAt)||now,id,owner,hash));}
 if(c.latestSessionId)queries.push(db.prepare('INSERT OR IGNORE INTO research_snapshots(id,owner,payload) SELECT id,owner,payload FROM research_sessions WHERE id=? AND owner=? AND expires_at>?').bind(c.latestSessionId,owner,now));
 // Remove only the identical migrated temporary row, never a concurrent legacy write.
 queries.push(db.prepare('DELETE FROM research_sessions WHERE id=? AND owner=? AND payload=? AND EXISTS(SELECT 1 FROM research_conversations WHERE id=? AND owner=? AND etag=?)').bind(id,owner,row.payload,id,owner,hash));
 await db.batch(queries);
}
export async function persistentList(db,owner,{query='',project='',offset=0}={}){
 const old=(await db.prepare("SELECT id FROM research_sessions WHERE owner=? AND expires_at>? AND json_extract(payload,'$.kind')='conversation'").bind(owner,Date.now()).all()).results;
 for(const r of old)await migrateConversation(db,owner,r.id);
 const q=String(query??'').trim().slice(0,200),projectId=String(project??'').slice(0,200),skip=Math.max(0,Math.min(100000,Number(offset)||0));
 const rows=(await db.prepare(`SELECT c.id,c.title,c.updated_at,c.project_id,(SELECT count(*) FROM research_messages m WHERE m.conversation_id=c.id AND m.owner=c.owner) AS turnCount FROM research_conversations c WHERE c.owner=? AND (?='' OR c.project_id=?) AND (?='' OR instr(lower(c.title),lower(?))>0 OR EXISTS(SELECT 1 FROM research_messages m WHERE m.conversation_id=c.id AND m.owner=c.owner AND instr(lower(m.search_text),lower(?))>0)) ORDER BY c.updated_at DESC LIMIT 51 OFFSET ?`).bind(owner,projectId,projectId,q,q,q,skip).all()).results;
 const conversations=[];for(const r of rows.slice(0,50)){const hits=q?(await db.prepare('SELECT id,substr(search_text,max(1,instr(lower(search_text),lower(?))-60),220) AS snippet FROM research_messages WHERE owner=? AND conversation_id=? AND instr(lower(search_text),lower(?))>0 ORDER BY created_at LIMIT 5').bind(q,owner,r.id,q).all()).results:[];conversations.push({id:r.id,title:r.title,updatedAt:new Date(r.updated_at).toISOString(),projectId:r.project_id,turnCount:r.turnCount,temporary:false,hits})}return {conversations,nextOffset:rows.length>50?skip+50:null};
}
export async function branchSelect(db,owner,id,leaf,revision){const r=await persistentRead(db,owner,id),c=r.conversation;if(c.pending)fail('本轮生成结束后可切换分支');if(c.revision!==revision)fail('会话已更新');const active=await db.prepare("SELECT id FROM research_jobs WHERE conversation_id=? AND owner=? AND status IN ('queued','running','stopping')").bind(id,owner).first();if(active)fail('本轮生成结束后可切换分支');c.turns=branchPath(r.rows,leaf);c.latestSessionId=c.turns.findLast(t=>Object.hasOwn(t,'sessionId'))?.sessionId||null;c.attachment=c.turns.findLast(t=>Object.hasOwn(t,'attachmentSnapshot'))?.attachmentSnapshot||null;c.revision++;c.updatedAt=new Date().toISOString();await persistentSave(db,owner,c,r.payload,async()=>{});return c}
export async function conversationExport(db,owner,id,format){const r=await persistentRead(db,owner,id);if(format==='json')return {format:'knowhow-dialogue/1',conversation:r.conversation,messages:r.rows.map(row=>({parentId:row.parent_id,...JSON.parse(row.payload)}))};return '# '+r.conversation.title+'\n\n'+r.conversation.turns.map(t=>'## '+t.question+'\n\n'+(t.answer?.text||'')+'\n\n状态：'+t.status+'\n\n'+(t.answer?.citations||[]).map(c=>'['+c.number+'] '+c.title+' '+(c.url||c.doi||'')+'\n'+(c.passages||[]).map(p=>p.excerpt||'').join('\n')).join('\n\n')).join('\n\n');}
