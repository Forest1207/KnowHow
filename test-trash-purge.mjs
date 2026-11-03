import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {Miniflare} from 'miniflare';
import {emptyState,validate} from './lib/pkm.mjs';
import * as operations from './lib/workspace-operations.mjs';
import {purgeTrash,pendingTrashCleanup} from './lib/trash-purge.mjs';
const at='2026-01-01T00:00:00.000Z';
const file=id=>({id,name:id+'.pdf',mime:'application/pdf',size:4,createdAt:at});
const item=(id,attachments=[],deleted=true)=>({id,title:id,attachments,links:[],tags:[],collectionIds:[],versions:[],...(deleted?{deletedAt:at}:{})});
async function fixture(t){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB'],r2Buckets:['BUCKET']});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB'),bucket=await mf.getR2Bucket('BUCKET');
 for(const file of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort())for(const sql of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 const set=async(items,owner='alice',revision=7)=>db.prepare('INSERT OR REPLACE INTO workspaces(owner,payload,revision,updated_at) VALUES(?,?,?,?)').bind(owner,JSON.stringify({...emptyState(),items}),revision,at).run();
 const get=async(owner='alice')=>{const row=await db.prepare('SELECT payload,revision FROM workspaces WHERE owner=?').bind(owner).first();return {state:JSON.parse(row.payload),revision:row.revision}};
 const add=async(id,itemId,owner='alice',key=encodeURIComponent(owner)+'/'+id)=>{await db.prepare('INSERT INTO attachments(id,owner,item_id,object_key,name,size,mime,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,owner,itemId,key,id+'.pdf',4,'application/pdf',at).run();await bucket.put(key,'test');return key};
 const env={DB:db,BUCKET:bucket};
 const deps={env,emptyState,validate,...operations,purgeTrash,pendingTrashCleanup,secureStorage:()=>false,authRoutes:async()=>null,resolveMember:async(_e,r)=>['alice','bob','a/b'].includes(r.headers.get('x-test-owner'))?{id:r.headers.get('x-test-owner')}:null,identity:async()=>null,console:{error(){}}};
 const auth=await readFile('lib/auth.ts','utf8');deps.strictOrigin=new Function('fail',stripTypeScriptTypes(auth.match(/^export function strictOrigin.*$/m)[0].replace('export ',''))+';return strictOrigin')((m,status)=>{throw Object.assign(new Error(m),{status})});
 const source=(await readFile('lib/api.ts','utf8')).replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
 const handle=new Function(...Object.keys(deps),stripTypeScriptTypes(source)+';return handle;')(...Object.values(deps));
 const call=(input,options={})=>handle(new Request('https://example.test'+(options.path||'/api/trash/purge'),{method:options.method||'POST',headers:{'x-test-owner':options.owner||'alice',origin:'https://example.test','content-type':'application/json',...options.headers},...(input===undefined?{}:{body:JSON.stringify(input)})}));
 const purge=(itemIds=['trash'],revision=7,extra={})=>call({itemIds,revision,confirmed:true,...extra});
 await set([item('trash',[file('pdf')]),item('keep',[],false)]);await set([item('foreign',[file('foreign-pdf')])],'bob');await add('pdf','trash');await add('foreign-pdf','foreign','bob');
 return {db,bucket,env,set,get,add,call,purge};
}
test('confirmed purge atomically removes trash, its row and bytes, without affecting another owner',async t=>{
 const f=await fixture(t),other=await f.get('bob');const response=await f.purge();assert.equal(response.status,200);const result=await response.json();assert.equal(result.complete,true);assert.equal(result.cleanupPending,0);assert.equal(result.revision,8);assert.deepEqual(result.state.items.map(i=>i.id),['keep']);assert.equal(await f.bucket.get('alice/pdf'),null);assert.equal(await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first(),null);assert.deepEqual(await f.get('bob'),other);assert.ok(await f.bucket.get('bob/foreign-pdf'));assert.equal((await f.call(undefined,{path:'/api/attachments/pdf',method:'GET'})).status,404);
});
test('auth, strict Origin, account mismatch, confirmation, revision and trash-only selection fail closed',async t=>{
 const f=await fixture(t),before=await f.get();
 for(const [input,options,status] of [
  [{itemIds:['trash'],revision:7,confirmed:true},{owner:'unknown'},401],
  [{itemIds:['trash'],revision:7,confirmed:true},{headers:{origin:'https://evil.test'}},403],
  [{itemIds:['trash'],revision:7,confirmed:true},{headers:{'x-pkm-user':'bob'}},409],
  [{itemIds:['trash'],revision:7},{},400],
  [{itemIds:['trash'],revision:6,confirmed:true},{},409],
  [{itemIds:['keep'],revision:7,confirmed:true},{},409],
  [{itemIds:['foreign'],revision:7,confirmed:true},{},409],
  [{itemIds:['trash','trash'],revision:7,confirmed:true},{},400],
 ]){assert.equal((await f.call(input,options)).status,status);assert.deepEqual(await f.get(),before);assert.ok(await f.bucket.get('alice/pdf'))}
});
test('shared attachment IDs are reparented to surviving references; links are never fetched',async t=>{
 const f=await fixture(t);await f.set([item('trash',[file('pdf'),{id:'link',kind:'link',name:'External',url:'https://invalid.example/file',createdAt:at}]),item('keep',[file('pdf')],false)]);
 const result=await (await f.purge()).json();assert.equal(result.complete,true);assert.equal((await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first()).item_id,'keep');assert.ok(await f.bucket.get('alice/pdf'));assert.equal((await f.call(undefined,{path:'/api/attachments/pdf',method:'GET'})).status,200);
});
test('shared object keys, even other-owner legacy references, retain bytes',async t=>{
 const f=await fixture(t);await f.add('other-ref','foreign','bob','alice/pdf');const result=await (await f.purge()).json();assert.equal(result.complete,true);assert.ok(await f.bucket.get('alice/pdf'));assert.ok(await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('other-ref').first());assert.equal(await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first(),null);
});
test('partial R2 failure revokes downloads and durably retries cleanup after reload',async t=>{
 const f=await fixture(t);await f.set([item('trash',[file('pdf'),file('second')]),item('keep',[],false)]);await f.add('second','trash');
 const real=f.env.BUCKET;f.env.BUCKET={delete:async key=>{if(key==='alice/second')throw Error('R2 unavailable');return real.delete(key)},get:key=>real.get(key)};
 const response=await f.purge(),result=await response.json();assert.equal(response.status,200);assert.equal(result.complete,false);assert.equal(result.cleanupPending,1);assert.match(result.warning,/重试/);assert.equal(await real.get('alice/pdf'),null);assert.ok(await real.get('alice/second'));
 assert.equal((await f.call(undefined,{path:'/api/attachments/second',method:'GET'})).status,404);assert.equal((await(await f.call(undefined,{path:'/api/state',method:'GET'})).json()).cleanupPending,1);
 f.env.BUCKET=real;const retry=await(await f.purge([],8)).json();assert.equal(retry.complete,true);assert.equal(retry.cleanupPending,0);assert.equal(retry.revision,8);assert.equal(await real.get('alice/second'),null);
});
test('active mutations prevent the atomic purge without persistent blocking or partial detach',async t=>{
 const f=await fixture(t),before=await f.get(),other=await operations.beginWorkspaceOperation(f.db,'alice');
 assert.equal((await f.purge()).status,409);assert.deepEqual(await f.get(),before);assert.equal((await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first()).item_id,'trash');assert.ok(await f.bucket.get('alice/pdf'));
 await operations.endWorkspaceOperation(f.db,other);assert.equal((await f.purge()).status,200);assert.equal((await f.db.prepare('SELECT blocked FROM workspace_guards WHERE owner=?').bind('alice').first()).blocked,0);
});
test('stale revision at commit cannot detach rows, even when another write completed after reading',async t=>{
 const f=await fixture(t),current=await f.get(),op=await operations.beginWorkspaceOperation(f.db,'alice');await f.set(current.state.items,'alice',8);
 await assert.rejects(purgeTrash({db:f.db,bucket:f.bucket,owner:'alice',operation:op,current,input:{itemIds:['trash'],revision:7,confirmed:true}}),{status:409});await operations.endWorkspaceOperation(f.db,op);
 assert.equal((await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first()).item_id,'trash');assert.ok(await f.bucket.get('alice/pdf'));assert.equal((await f.get()).revision,8);
});
test('SQL failure rolls back the attachment mark and reports an uncertain result honestly',async t=>{
 const f=await fixture(t),current=await f.get(),op=await operations.beginWorkspaceOperation(f.db,'alice');
 await f.db.prepare("CREATE TRIGGER fail_purge BEFORE UPDATE ON workspaces BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run();
 await assert.rejects(purgeTrash({db:f.db,bucket:f.bucket,owner:'alice',operation:op,current,input:{itemIds:['trash'],revision:7,confirmed:true}}),e=>e.status===503&&/核实/.test(e.message));await operations.endWorkspaceOperation(f.db,op);
 assert.deepEqual(await f.get(),current);assert.equal((await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first()).item_id,'trash');assert.ok(await f.bucket.get('alice/pdf'));
});
test('missing R2 object is idempotently cleared and encoded owner namespace stays isolated',async t=>{
 const f=await fixture(t);await f.set([item('trash',[file('encoded')])],'a/b');await f.add('encoded','trash','a/b');await f.bucket.delete('a%2Fb/encoded');
 const response=await f.call({itemIds:['trash'],revision:7,confirmed:true},{owner:'a/b'});assert.equal(response.status,200);assert.equal((await response.json()).complete,true);assert.ok(await f.bucket.get('alice/pdf'));
});
test('failed row cleanup after successful object deletion remains retryable',async t=>{
 const f=await fixture(t);await f.db.prepare("CREATE TRIGGER fail_cleanup BEFORE DELETE ON attachments BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run();
 const result=await(await f.purge()).json();assert.equal(result.complete,false);assert.equal(result.cleanupPending,1);assert.equal(await f.bucket.get('alice/pdf'),null);assert.equal((await f.call(undefined,{path:'/api/attachments/pdf',method:'GET'})).status,404);
 await f.db.prepare('DROP TRIGGER fail_cleanup').run();assert.equal((await(await f.purge([],8)).json()).complete,true);
});
test('wrong object namespace is never deleted and stays pending for investigation',async t=>{
 const f=await fixture(t);await f.db.prepare('UPDATE attachments SET object_key=? WHERE id=?').bind('bob/foreign-pdf','pdf').run();
 const result=await(await f.purge()).json();assert.equal(result.complete,false);assert.equal(result.cleanupPending,1);assert.ok(await f.bucket.get('bob/foreign-pdf'));
});
test('pending cleanup is bounded and can finish in explicit subsequent batches',async t=>{
 const f=await fixture(t);await f.db.prepare('DELETE FROM attachments WHERE id=?').bind('pdf').run();await f.bucket.delete('alice/pdf');const files=Array.from({length:101},(_,i)=>file('bulk-'+i));await f.set([item('trash',files)]);
 for(const a of files)await f.add(a.id,'trash');
 const result=await(await f.purge()).json();assert.equal(result.complete,false);assert.equal(result.cleanupPending,1);assert.equal(result.revision,8);
 const retry=await(await f.purge([],8)).json();assert.equal(retry.complete,true);assert.equal(retry.cleanupPending,0);assert.equal(retry.revision,8);
});
test('unavailable cleanup count is unknown, never falsely complete, and state can still load',async t=>{
 const f=await fixture(t),db=f.env.DB;f.env.DB={prepare:sql=>{if(sql.startsWith('SELECT COUNT(*) AS count FROM attachments WHERE owner='))throw Error('count unavailable');return db.prepare(sql)},batch:stmts=>db.batch(stmts)};
 const result=await(await f.purge()).json();assert.equal(result.complete,false);assert.equal(result.cleanupPending,null);
 const response=await f.call(undefined,{path:'/api/state',method:'GET'});assert.equal(response.status,200);assert.equal((await response.json()).cleanupPending,null);
});
