import {readJsonBody,readRequestBytes} from '../request-body.mjs';
import {fail,isId,LIMITS,migrateLegacy,sourceSnapshot,digest} from './model.mjs';
import {access,publicBoard,readScene,applyDelta,signTicket} from './store.mjs';
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const body=r=>readJsonBody(r,2*1024*1024);
const available=E=>!!(E.COLLAB_SERVICE_URL&&E.COLLAB_SIGNING_KEY?.length>=32);
async function relay(E,board,member,action,input){const ticket=await signTicket(E.COLLAB_SIGNING_KEY,{board,member,exp:Date.now()+60000,action,payloadHash:await digest(input)});const result=await fetch(E.COLLAB_SERVICE_URL.replace(/\/$/,'')+'/rooms/'+board+'/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+ticket},body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});const value=await result.json();if(!result.ok)fail(value.error||'协作服务暂不可用',result.status);return value}
export async function handleWhiteboards({request,E,user,readWorkspace}){
 const path=new URL(request.url).pathname;if(!path.startsWith('/api/canvases'))return null;
 const member=user.id;if(request.method!=='GET'&&request.headers.get('x-pkm-user')!==member)fail('请重新打开画布',403);
 if(path==='/api/canvases'&&request.method==='GET'){
  const rows=await E.DB.prepare(`SELECT b.id,b.title,b.revision,b.shared,b.legacy_scope,b.acl_version,CASE WHEN b.owner=? THEN 'owner' ELSE p.role END AS role FROM whiteboards b LEFT JOIN whiteboard_members p ON p.board_id=b.id AND p.member_id=? WHERE b.owner=? OR p.member_id=? ORDER BY b.updated_at DESC`).bind(member,member,member,member).all();return json({boards:rows.results.map(publicBoard),collaborationConfigured:available(E)});
 }
 if(path==='/api/canvases/research-links'&&request.method==='GET'){
  const projectId=new URL(request.url).searchParams.get('projectId');if(!isId(projectId))fail('项目标识无效');
  const rows=await E.DB.prepare(`SELECT b.id,b.title,w.id AS bindingId,w.source FROM whiteboard_bindings w JOIN whiteboards b ON b.id=w.board_id WHERE b.owner=? AND w.owner=? AND json_extract(w.source,'$.projectId')=? AND EXISTS(SELECT 1 FROM json_each(b.scene,'$.elements') e WHERE json_extract(e.value,'$.customData.bindingId')=w.id AND COALESCE(json_extract(e.value,'$.isDeleted'),0)=0)`).bind(member,member,projectId).all();
  return json({links:rows.results.map(r=>({boardId:r.id,title:r.title,bindingId:r.bindingId,source:JSON.parse(r.source)}))});
 }
 if(path==='/api/canvases/migration-preview'&&request.method==='POST'){const input=await body(request),current=await readWorkspace(member),scope=input.scope||'';if(scope&&!current.state.topics.some(t=>t.id===scope))fail('旧画布不存在',404);const migrated=migrateLegacy(current.state,scope);return json({...migrated,bindings:undefined,workspaceRevision:current.revision})}
 if(path==='/api/canvases'&&request.method==='POST'){
  const input=await body(request);if(!isId(input.id)||typeof input.title!=='string'||!input.title.trim()||input.title.length>300)fail('画布名称或标识无效');
  const existing=await E.DB.prepare('SELECT * FROM whiteboards WHERE id=?').bind(input.id).first();if(existing){if(existing.owner!==member)fail('画布标识已存在',409);return json(await readScene(E.DB,input.id,member))}
  const migration=input.legacyScope!==undefined;let scene={elements:[],appState:{viewBackgroundColor:'#ffffff'}},bindings=[],backupKey=null;
  if(migration){const current=await readWorkspace(member);if(input.workspaceRevision!==current.revision)fail('旧画布已更新，请重新预览',409);if(input.legacyScope&&!current.state.topics.some(t=>t.id===input.legacyScope))fail('旧画布不存在',404);const old=await E.DB.prepare('SELECT id FROM whiteboards WHERE owner=? AND legacy_scope=?').bind(member,input.legacyScope).first();if(old)return json(await readScene(E.DB,old.id,member));({scene,bindings}=migrateLegacy(current.state,input.legacyScope));backupKey='whiteboard-backups/'+member+'/'+input.id+'.json';await E.BUCKET.put(backupKey,JSON.stringify({scope:input.legacyScope,revision:current.revision,state:current.state}),{httpMetadata:{contentType:'application/json'}})}
  // Private bindings can be staged first: no readable board exists until every binding is durable.
  for(let i=0;i<bindings.length;i+=20){const batch=bindings.slice(i,i+20);await E.DB.prepare('INSERT INTO whiteboard_bindings(id,board_id,owner,source,snapshot) VALUES '+batch.map(()=>'(?,?,?,?,?)').join(',')).bind(...batch.flatMap(b=>[b.id,input.id,member,JSON.stringify(b.source),JSON.stringify(b.snapshot)])).run()}
  const now=Date.now();
  const statement=migration?E.DB.prepare('INSERT INTO whiteboards(id,owner,title,legacy_scope,scene,backup_key,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM workspaces WHERE owner=? AND revision=?)').bind(input.id,member,input.title.trim(),input.legacyScope,JSON.stringify(scene),backupKey,now,now,member,input.workspaceRevision):E.DB.prepare('INSERT INTO whiteboards(id,owner,title,legacy_scope,scene,backup_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(input.id,member,input.title.trim(),null,JSON.stringify(scene),null,now,now);
  try{const saved=migration?(await E.DB.batch([statement,E.DB.prepare('UPDATE workspaces SET revision=revision+1 WHERE owner=? AND revision=? AND changes()=1').bind(member,input.workspaceRevision)]))[0]:await statement.run();if(saved.meta.changes!==1)fail('旧画布已更新，请重新预览',409)}catch(e){const existing=await E.DB.prepare('SELECT id FROM whiteboards WHERE owner=? AND (id=? OR legacy_scope=?)').bind(member,input.id,migration?input.legacyScope:null).first();if(existing)return json(await readScene(E.DB,existing.id,member));throw e}
  return json(await readScene(E.DB,input.id,member),201);
 }
 const route=/^\/api\/canvases\/([\w-]+)(?:\/(.*))?$/.exec(path);if(!route)fail('画布接口不存在',404);const [,id,action='']=route;
 const board=await access(E.DB,id,member,request.method!=='GET'&&!['ticket'].includes(action));
 if(action===''&&request.method==='GET')return json(await readScene(E.DB,id,member));
 if(action==='scene'&&request.method==='PATCH'){
  const input=await body(request);
  // An unshared board's authenticated save does not depend on a live room.
  if(!board.shared)return json(await applyDelta(E.DB,id,member,input,{privateOnly:true}));
  if(!available(E))fail('共享画布暂不可同步，请等待协作服务恢复',503);
  return json(await relay(E,id,member,'update',input));
 }
 if(action==='ticket'&&request.method==='POST'){
  if(!available(E)){
   if(!board.shared)return json({realtimeAvailable:false});
   fail('实时协作服务尚未配置',503);
  }
  try{await relay(E,id,member,'health',{})}catch{
   // Recheck with the authoritative store: a relay failure is not a role change.
   const current=await access(E.DB,id,member);
   if(!current.shared)return json({realtimeAvailable:false});
   fail('协作服务暂不可用',503);
  }
  const token=await signTicket(E.COLLAB_SIGNING_KEY,{board:id,member,name:user.displayName||'成员',action:'connect',acl:board.acl_version,exp:Date.now()+60000});const url=new URL(E.COLLAB_SERVICE_URL);url.protocol=url.protocol==='https:'?'wss:':'ws:';url.pathname='/rooms/'+id+'/connect';return json({url:url.href,token});
 }
 if(action==='members'&&request.method==='GET'){if(board.role!=='owner')fail('只有所有者可管理成员',403);const rows=await E.DB.prepare('SELECT p.member_id AS id,p.role,MIN(i.email) AS email FROM whiteboard_members p LEFT JOIN identities i ON i.member_id=p.member_id WHERE p.board_id=? GROUP BY p.member_id,p.role').bind(id).all();return json({members:rows.results})}
 if(action==='members'&&request.method==='POST'){
  if(board.role!=='owner')fail('只有所有者可管理成员',403);const input=await body(request);if(!available(E))fail('请先部署实时协作服务，再分享画布',503);await relay(E,id,member,'health',{});
  if(!input.confirmed||input.revision!==board.revision)fail('请核对当前画布的全部共享内容后确认',409);
  if(!['viewer','editor','remove'].includes(input.role))fail('共享权限无效');const target=await E.DB.prepare('SELECT DISTINCT m.id FROM members m JOIN identities i ON i.member_id=m.id WHERE lower(i.email)=? AND m.active=1').bind(String(input.email||'').trim().toLowerCase()).first();if(!target||target.id===member)fail('请输入另一位已登录成员的邮箱');
  const change=await E.DB.batch([E.DB.prepare('UPDATE whiteboards SET acl_version=acl_version+1,shared=1 WHERE id=? AND revision=? AND acl_version=?').bind(id,board.revision,board.acl_version),input.role==='remove'?E.DB.prepare('DELETE FROM whiteboard_members WHERE board_id=? AND member_id=? AND changes()=1').bind(id,target.id):E.DB.prepare('INSERT INTO whiteboard_members(board_id,member_id,role) SELECT ?,?,? WHERE changes()=1 ON CONFLICT(board_id,member_id) DO UPDATE SET role=excluded.role').bind(id,target.id,input.role)]);
  if(change[0].meta.changes!==1)fail('画布已变化，请重新核对共享内容',409);
  // Connections also revalidate on every message and heartbeat, even if notification fails.
  await relay(E,id,member,'permissions',{}).catch(()=>{});return json({saved:true});
 }
 if(action==='bindings'&&request.method==='POST'){
  if(board.role!=='owner')fail('研究来源仅由画布所有者发布',403);const input=await body(request);input.source=sourceIdentity(input.source);if(!input.confirmed||!isId(input.id))fail('请核对要发布的研究摘要');const snapshot=sourceSnapshot((await readWorkspace(member)).state,input.source);if(input.snapshotDigest!==await digest(snapshotContent(snapshot)))fail('原研究内容已变化，请重新核对',409);
  const existing=await E.DB.prepare('SELECT * FROM whiteboard_bindings WHERE id=?').bind(input.id).first();if(existing){if(existing.board_id!==id||existing.owner!==member||existing.source!==JSON.stringify(input.source))fail('摘要标识已被使用',409);return json({id:existing.id,snapshot:JSON.parse(existing.snapshot)})}const source=JSON.stringify(input.source);await E.DB.prepare('INSERT INTO whiteboard_bindings(id,board_id,owner,source,snapshot) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM whiteboard_bindings WHERE board_id=? AND owner=? AND source=?)').bind(input.id,id,member,source,JSON.stringify(snapshot),id,member,source).run();const saved=await E.DB.prepare('SELECT id,snapshot FROM whiteboard_bindings WHERE board_id=? AND owner=? AND source=? ORDER BY rowid LIMIT 1').bind(id,member,source).first();return json({id:saved.id,snapshot:JSON.parse(saved.snapshot)});
 }
 if(action==='binding-preview'&&request.method==='POST'){if(board.role!=='owner')fail('仅所有者可读取私有研究来源',403);const input=await body(request),snapshot=sourceSnapshot((await readWorkspace(member)).state,input.source);return json({snapshot,digest:await digest(snapshotContent(snapshot))})}
 if(action.startsWith('bindings/')&&request.method==='PATCH'){
  if(board.role!=='owner')fail('仅所有者可更新研究摘要',403);
  const input=await body(request),row=await E.DB.prepare('SELECT * FROM whiteboard_bindings WHERE id=? AND board_id=?').bind(action.slice(9),id).first();if(!row)fail('关联已移除',404);
  if(!input.confirmed)fail('请确认摘要更新');const source=JSON.parse(row.source),snapshot=sourceSnapshot((await readWorkspace(member)).state,source),old=JSON.parse(row.snapshot);
  if(input.snapshotDigest!==await digest(snapshotContent(snapshot)))fail('原研究内容已变化，请重新核对',409);
  if(JSON.stringify(snapshotContent(old))===JSON.stringify(snapshotContent(snapshot)))return json({id:row.id,snapshot:old,source,current:snapshot});
  if(input.previousDigest!==await digest(snapshotContent(old)))fail('白板摘要已更新，请重新核对',409);
  const saved=await E.DB.prepare('UPDATE whiteboard_bindings SET snapshot=? WHERE id=? AND board_id=? AND snapshot=? AND EXISTS(SELECT 1 FROM whiteboards WHERE id=? AND owner=? AND revision=? AND acl_version=?)').bind(JSON.stringify(snapshot),row.id,id,row.snapshot,id,member,board.revision,board.acl_version).run();if(saved.meta.changes!==1)fail('白板已变化，请重新核对',409);
  return json({id:row.id,snapshot,source,current:snapshot});
 }
 if(action.startsWith('bindings/')&&request.method==='GET'){const row=await E.DB.prepare('SELECT * FROM whiteboard_bindings WHERE id=? AND board_id=?').bind(action.slice(9),id).first();if(!row)fail('关联已移除',404);const result={id:row.id,snapshot:JSON.parse(row.snapshot)};if(board.role==='owner'){result.digest=await digest(snapshotContent(result.snapshot));result.source=JSON.parse(row.source);try{result.current=sourceSnapshot((await readWorkspace(member)).state,result.source)}catch{result.missing=true}}return json(result)}
 if(action==='assets'&&request.method==='POST'){
  const mime=request.headers.get('content-type')?.split(';')[0];if(!['image/png','image/jpeg','image/webp','image/gif'].includes(mime))fail('仅支持 PNG、JPEG、WebP、GIF 图片');const bytes=await readRequestBytes(request,LIMITS.assetBytes,'图片超过 20 MB');
  if(!imageSignature(bytes,mime))fail('图片内容与格式不符');const assetId=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''),key='whiteboard-assets/'+id+'/'+assetId,exists=await E.DB.prepare('SELECT id FROM whiteboard_assets WHERE id=? AND board_id=?').bind(assetId,id).first();
  if(!exists){const total=await E.DB.prepare('SELECT SUM(size) AS size FROM whiteboard_assets WHERE board_id=?').bind(id).first();if((total.size||0)+bytes.byteLength>LIMITS.boardAssetBytes)fail('此画布图片总量超过 100 MB');await E.BUCKET.put(key,bytes,{httpMetadata:{contentType:mime}});const inserted=await E.DB.prepare('INSERT OR IGNORE INTO whiteboard_assets(id,board_id,object_key,mime,size,created_at) SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT SUM(size) FROM whiteboard_assets WHERE board_id=?),0)+?<=?').bind(assetId,id,key,mime,bytes.byteLength,Date.now(),id,bytes.byteLength,LIMITS.boardAssetBytes).run();if(!inserted.meta.changes&&!await E.DB.prepare('SELECT id FROM whiteboard_assets WHERE board_id=? AND id=?').bind(id,assetId).first()){await E.BUCKET.delete(key);fail('此画布图片总量超过 100 MB')}}
  return json({id:assetId,mime,size:bytes.byteLength});
 }
 if(action.startsWith('assets/')&&request.method==='GET'){const row=await E.DB.prepare('SELECT * FROM whiteboard_assets WHERE id=? AND board_id=?').bind(action.slice(7),id).first();if(!row)fail('图片不存在',404);const obj=await E.BUCKET.get(row.object_key);if(!obj)fail('图片暂不可用',404);return new Response(obj.body,{headers:{'Content-Type':row.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})}
 if(action==='backup'&&request.method==='GET'){if(board.role!=='owner'||!board.backup_key)fail('迁移备份不存在',404);const obj=await E.BUCKET.get(board.backup_key);if(!obj)fail('备份暂不可用',404);return new Response(obj.body,{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="legacy-canvas-backup.json"','Cache-Control':'no-store'}})}
 fail('画布接口不存在',404);
}
const snapshotContent=s=>({kind:s.kind,title:s.title,summary:s.summary});
function imageSignature(buffer,mime){const b=new Uint8Array(buffer),ascii=(a,n)=>new TextDecoder().decode(b.slice(a,a+n));return mime==='image/png'?b[0]===137&&ascii(1,3)==='PNG':mime==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:mime==='image/gif'?['GIF87a','GIF89a'].includes(ascii(0,6)):ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP'}
export async function assertLegacyBoardWrite(db,member,before,after){
 let rows;try{rows=await db.prepare('SELECT legacy_scope FROM whiteboards WHERE owner=? AND legacy_scope IS NOT NULL').bind(member).all()}catch(e){if(/no such table: whiteboards/.test(e.message))return;throw e}
 for(const {legacy_scope:scope}of rows.results){for(const table of ['topics','edges','canvasGroups']){const select=s=>{const nodes=new Set(s.topics.filter(t=>(t.parentId||'')===scope).map(t=>t.id));return (s[table]||[]).filter(r=>table==='edges'?nodes.has(r.from)||nodes.has(r.to):(r.parentId||'')===scope).map(r=>table==='topics'?Object.fromEntries(Object.entries(r).filter(([k])=>!['project','title','note','question','field','level'].includes(k))):r)};if(JSON.stringify(select(before))!==JSON.stringify(select(after)))fail('此画布已迁移，请在新白板编辑；旧数据保留为备份',409,'canvas_migrated')}
 }
}

function sourceIdentity(s){if(s?.kind==='project')return {kind:s.kind,projectId:s.projectId,...(s.recordId?{recordId:s.recordId}:{questionId:s.questionId})};return {kind:s?.kind,id:s?.id}}
