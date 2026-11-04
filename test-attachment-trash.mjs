import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {Miniflare} from 'miniflare';
import {emptyState,validate} from './lib/pkm.mjs';
import * as operations from './lib/workspace-operations.mjs';
import {trashAttachment} from './lib/attachment-trash.mjs';
import {reconcileManualItem,invalidateAI} from './lib/ai-result.mjs';
import {discoveryState} from './lib/discovery.mjs';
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
 const deps={env,emptyState,validate,...operations,purgeTrash,pendingTrashCleanup,trashAttachment,reconcileManualItem,invalidateAI,discoveryState,secureStorage:()=>false,authRoutes:async()=>null,resolveMember:async(_e,r)=>['alice','bob','a/b'].includes(r.headers.get('x-test-owner'))?{id:r.headers.get('x-test-owner')}:null,identity:async()=>null,console:{error(){}}};
 const auth=await readFile('lib/auth.ts','utf8');deps.strictOrigin=new Function('fail',stripTypeScriptTypes(auth.match(/^export function strictOrigin.*$/m)[0].replace('export ',''))+';return strictOrigin')((m,status)=>{throw Object.assign(new Error(m),{status})});
 const source=(await readFile('lib/api.ts','utf8')).replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
 const handle=new Function(...Object.keys(deps),stripTypeScriptTypes(source)+';return handle;')(...Object.values(deps));
 const call=(input,options={})=>handle(new Request('https://example.test'+(options.path||'/api/trash/purge'),{method:options.method||'POST',headers:{'x-test-owner':options.owner||'alice',origin:'https://example.test','content-type':'application/json',...options.headers},...(input===undefined?{}:{body:JSON.stringify(input)})}));
 const purge=(itemIds=['trash'],revision=7,extra={})=>call({itemIds,revision,confirmed:true,...extra});
 await set([item('trash',[file('pdf')]),item('keep',[],false)]);await set([item('foreign',[file('foreign-pdf')])],'bob');await add('pdf','trash');await add('foreign-pdf','foreign','bob');
 return {db,bucket,env,set,get,add,call,purge};
}
const remove=(f,input={},options={})=>f.call({itemId:'source',attachmentId:'pdf',revision:7,...input},{path:'/api/attachments/delete',...options});
const prepare=async f=>f.set([item('source',[file('pdf')],false),item('keep',[],false)]).then(()=>f.db.prepare('UPDATE attachments SET item_id=? WHERE id=?').bind('source','pdf').run());

test('attachment deletion retains bytes and row, enters trash and restores as an independent file',async t=>{
 const f=await fixture(t);await prepare(f);const foreign=await f.get('bob');
 const response=await remove(f);assert.equal(response.status,200);const result=await response.json();
 const trash=result.state.items.find(x=>x.id===result.trashedItemId),source=result.state.items.find(x=>x.id==='source');
 assert.ok(trash.deletedAt);assert.equal(trash.type,'attachment');assert.deepEqual(trash.attachments,[file('pdf')]);assert.equal(source.attachments.length,0);assert.equal(result.revision,8);
 assert.equal((await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first()).item_id,trash.id);assert.equal(await(await f.bucket.get('alice/pdf')).text(),'test');assert.deepEqual(await f.get('bob'),foreign);
 const state=structuredClone(result.state);delete state.items.find(x=>x.id===trash.id).deletedAt;
 const restore=await f.call({state,revision:8},{path:'/api/state',method:'PUT'});assert.equal(restore.status,200);assert.ok(!(await restore.json()).state.items.find(x=>x.id===trash.id).deletedAt);
 assert.equal((await f.call(undefined,{path:'/api/attachments/pdf',method:'GET'})).status,200);
});
test('standalone attachment deletion keeps its item ID and all metadata in trash',async t=>{
 const f=await fixture(t);await prepare(f);const current=await f.get();current.state.items[0].type='attachment';current.state.items[0].note='keep note';await f.set(current.state.items);
 const result=await(await remove(f)).json();assert.equal(result.trashedItemId,'source');assert.equal(result.state.items.length,2);assert.equal(result.state.items[0].note,'keep note');assert.equal(result.state.items[0].attachments[0].id,'pdf');assert.ok(result.state.items[0].deletedAt);
});
test('shared attachment stays with a live reference, including after explicit trash purge',async t=>{
 const f=await fixture(t);await prepare(f);await f.set([item('source',[file('pdf')],false),item('keep',[file('pdf')],false)]);
 const result=await(await remove(f)).json();assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind('pdf').first()).item_id,'keep');assert.ok(await f.bucket.get('alice/pdf'));assert.notEqual(result.attachmentId,'pdf');assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind(result.attachmentId).first()).item_id,result.trashedItemId);
 const purged=await f.purge([result.trashedItemId],8);assert.equal(purged.status,200);assert.equal((await purged.json()).complete,true);assert.ok(await f.bucket.get('alice/pdf'));assert.equal((await f.get()).state.items.find(x=>x.id==='keep').attachments[0].id,'pdf');
});
test('linked attachment moves to trash without external fetch or storage deletion',async t=>{
 const f=await fixture(t);const link={id:'link',kind:'link',name:'Link',url:'https://invalid.example/file',createdAt:at};await f.set([item('source',[link],false)]);
 f.env.BUCKET={get(){throw Error('must not read')},delete(){throw Error('must not delete')}};
 const response=await remove(f,{attachmentId:'link'});assert.equal(response.status,200);assert.deepEqual((await response.json()).state.items.find(x=>x.deletedAt).attachments,[link]);
});
test('delete never calls object deletion, even when storage would fail',async t=>{
 const f=await fixture(t);await prepare(f);let calls=0;f.env.BUCKET={delete(){calls++;throw Error('unavailable')}};
 assert.equal((await remove(f)).status,200);assert.equal(calls,0);assert.ok(await f.bucket.get('alice/pdf'));
});
test('missing, invalid and stale revision plus repeat deletion preserve storage',async t=>{
 const f=await fixture(t);await prepare(f);const before=await f.get();
 for(const revision of [undefined,null,'7',0,8]){assert.equal((await remove(f,{revision})).status,409);assert.deepEqual(await f.get(),before)}
 const result=await(await remove(f)).json();const current=await f.get();assert.equal((await remove(f,{itemId:result.trashedItemId,revision:8})).status,409);assert.deepEqual(await f.get(),current);assert.ok(await f.bucket.get('alice/pdf'));
});
test('authentication, cross-owner and Origin checks preserve all data',async t=>{
 const f=await fixture(t);await prepare(f);const before=await f.get();
 for(const [options,status] of [[{owner:'unknown'},401],[{owner:'bob'},404],[{headers:{origin:'https://evil.test'}},403],[{headers:{'x-pkm-user':'bob'}},409]]){assert.equal((await remove(f,{},options)).status,status);assert.deepEqual(await f.get(),before);assert.ok(await f.bucket.get('alice/pdf'))}
});
test('another active operation blocks delete without partial row reassignment',async t=>{
 const f=await fixture(t);await prepare(f);const before=await f.get(),op=await operations.beginWorkspaceOperation(f.db,'alice');
 assert.equal((await remove(f)).status,409);assert.deepEqual(await f.get(),before);assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind('pdf').first()).item_id,'source');
 await operations.endWorkspaceOperation(f.db,op);assert.equal((await remove(f)).status,200);
});
test('stale revision and expired lease at commit cannot change state or row',async t=>{
 const f=await fixture(t);await prepare(f);const current=await f.get(),op=await operations.beginWorkspaceOperation(f.db,'alice');
 await f.set(current.state.items,'alice',8);
 await assert.rejects(trashAttachment({db:f.db,owner:'alice',operation:op,current,input:{itemId:'source',attachmentId:'pdf',revision:7}}),{status:409});
 await f.set(current.state.items);await f.db.prepare('UPDATE workspace_guards SET epoch=epoch+1 WHERE owner=?').bind('alice').run();
 await assert.rejects(trashAttachment({db:f.db,owner:'alice',operation:op,current,input:{itemId:'source',attachmentId:'pdf',revision:7}}),{status:409});
 assert.deepEqual(await f.get(),current);assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind('pdf').first()).item_id,'source');await operations.endWorkspaceOperation(f.db,op);
});
test('database failure rolls back row and state atomically',async t=>{
 const f=await fixture(t);await prepare(f);const before=await f.get();await f.db.prepare("CREATE TRIGGER fail_trash BEFORE UPDATE ON workspaces BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run();
 assert.equal((await remove(f)).status,503);assert.deepEqual(await f.get(),before);assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind('pdf').first()).item_id,'source');assert.ok(await f.bucket.get('alice/pdf'));
});
test('missing or already-revoked attachment rows reject without hiding manifest',async t=>{
 const f=await fixture(t);await prepare(f);const before=await f.get();await f.db.prepare("UPDATE attachments SET item_id='' WHERE id=?").bind('pdf').run();
 assert.equal((await remove(f)).status,409);assert.deepEqual(await f.get(),before);await f.db.prepare('DELETE FROM attachments WHERE id=?').bind('pdf').run();assert.equal((await remove(f)).status,409);assert.deepEqual(await f.get(),before);
});

test('shared attachment restores and moves independently while keeping shared bytes',async t=>{
 const f=await fixture(t);await prepare(f);await f.set([item('source',[file('pdf')],false),item('keep',[file('pdf')],false)]);
 const result=await(await remove(f)).json(),state=structuredClone(result.state);delete state.items.find(x=>x.id===result.trashedItemId).deletedAt;
 assert.equal((await f.call({state,revision:8},{path:'/api/state',method:'PUT'})).status,200);
 const moved=await f.call({attachmentId:result.attachmentId,fromItemId:result.trashedItemId,toItemId:'source',revision:9},{path:'/api/attachments/move'});assert.equal(moved.status,200);
 assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind('pdf').first()).item_id,'keep');assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind(result.attachmentId).first()).item_id,'source');assert.ok(await f.bucket.get('alice/pdf'));
});

test('alias insertion rolls back on failed workspace commit',async t=>{
 const f=await fixture(t);await prepare(f);await f.set([item('source',[file('pdf')],false),item('keep',[file('pdf')],false)]);
 const before=await f.get(),rows=(await f.db.prepare('SELECT * FROM attachments').all()).results;
 await f.db.prepare("CREATE TRIGGER fail_alias BEFORE UPDATE ON workspaces BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run();
 assert.equal((await remove(f)).status,503);assert.deepEqual(await f.get(),before);assert.deepEqual((await f.db.prepare('SELECT * FROM attachments').all()).results,rows);assert.ok(await f.bucket.get('alice/pdf'));
});
for(const aliasFirst of [true,false])test('purge both shared aliases in order '+aliasFirst,async t=>{
 const f=await fixture(t);await prepare(f);await f.set([item('source',[file('pdf')],false),item('keep',[file('pdf')],true)]);
 const response=await remove(f);assert.equal(response.status,200);const result=await response.json();assert.notEqual(result.attachmentId,'pdf');
 const first=aliasFirst?result.trashedItemId:'keep',last=aliasFirst?'keep':result.trashedItemId;
 assert.equal((await f.purge([first],8)).status,200);assert.ok(await f.bucket.get('alice/pdf'));
 assert.equal((await f.purge([last],9)).status,200);assert.equal(await f.bucket.get('alice/pdf'),null);
 assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM attachments WHERE owner=?').bind('alice').first()).n,0);
});

import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
class Element {
 constructor(tag='div'){this.tagName=tag;this.children=[];this.attrs={};this.value='';this.hidden=false;this.className='';this.dataset={};this.classList={remove(){},toggle(){return true}};this._text=''}
 set textContent(v){this._text=String(v)} get textContent(){return this._text+this.children.map(x=>typeof x==='string'?x:x.textContent||'').join('')}
 append(...children){this.children.push(...children)} prepend(...c){this.children.unshift(...c)} replaceChildren(...c){this.children=c} setAttribute(k,v){this.attrs[k]=String(v)} add(x){this.append(x)} addEventListener(type,handler){(this.listeners??={})[type]=handler} showModal(){this.open=true}close(){this.open=false}focus(){}click(){this.onclick?.()}scrollIntoView(){}remove(){}
}
function uiFixture({classicGlobal=false}={}){const roots=new Map();for(const id of ['homeButton','composer','composerInput','composerAdd','nav','collections','content','breadcrumb','menuToggle','cloudBadge','connection','error','notice','editForm','saveEditor','fields','editor','modalTitle','closeEditor','cancelEditor','addCollection','quickCreate','quickSearch','searchDialog','searchInput','searchResults'])roots.set(id,new Element());function walk(e){return [e,...e.children.flatMap(x=>x instanceof Element?walk(x):[])]}const all=()=>[...roots.values()].flatMap(walk);const document={body:new Element('body'),createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t),querySelector:s=>s.startsWith('#')?roots.get(s.slice(1))||all().find(e=>e.id===s.slice(1)):s==='input[type=search]'?all().find(e=>e.type==='search'):s==='dialog[open]'?[...roots.values()].find(e=>e.open):all().find(e=>e.className.split(' ').includes(s.slice(1))),querySelectorAll:()=>[],addEventListener(){}};const ctx=vm.createContext({window:{},document,console,URL,URLSearchParams,crypto:webcrypto,File:class{},Option:class extends Element{constructor(t,v){super('option');this.textContent=t;this.value=v}},matchMedia:()=>({matches:false}),setTimeout,clearTimeout,Blob,localStorage:{getItem:()=>null}});let source=readFileSync('ui/app.js','utf8').replace(/init\(\);\s*$/,'');if(classicGlobal)vm.runInContext('globalThis.window=globalThis',ctx);vm.runInContext(source,ctx);const run=s=>vm.runInContext(s,ctx);run(`state={schemaVersion:2,items:[{id:'a',title:'Alpha <script>',authors:'A',date:'2024',tags:['tag'],note:'Original note',abstract:'A real abstract',collectionIds:['c'],links:[],attachments:[]},{id:'b',title:'Beta',authors:'B',date:'2025',tags:[],collectionIds:[],links:[],attachments:[]}],collections:[{id:'c',name:'Collection'}],topics:[{id:'t1',title:'First',note:'note',level:1},{id:'t2',title:'Second',level:2}],edges:[{id:'e',from:'t1',to:'t2',relation:'补充'}],subscriptions:[],runs:[]};revision=0;`);return{run,roots,all,document,ctx}}

test('committed attachment trash survives failed readback, reconnect and undo', async t=>{
 const f=await fixture(t);await prepare(f);const u=uiFixture(),current=await f.get();
 u.ctx.initial=current;
 u.ctx.bridge=async(path,options={})=>{if(path==='/api/state'&&(!options.method||options.method==='GET')&&u.ctx.failReadback){u.ctx.failReadback=false;throw Error('synthetic disconnected readback')};return f.call(options.body?JSON.parse(options.body):undefined,{path,method:options.method||'GET'});};
 u.run(`sessionUser={id:'alice'};state=clone(initial.state);revision=initial.revision;libraryUndoStack=[{state:clone(state),revision:6}];globalThis.confirm=()=>true;globalThis.fetch=bridge;globalThis.failReadback=true;globalThis.location={hash:'',origin:'https://example.test'};`);
 assert.equal(await u.run('deleteLibraryAttachment(state.items[0],state.items[0].attachments[0])'),false);
 assert.match(u.roots.get('error').textContent,/结果尚未核实.*刷新/);assert.doesNotMatch(u.roots.get('error').textContent,/没有保存|未保存/);
 assert.equal((await f.get()).revision,8);assert.equal((await f.get()).state.items.filter(i=>i.deletedAt).length,1);
 assert.equal(u.run('libraryUndoStack.length'),0);assert.equal(u.run('revision'),7);
 await u.run('init()');assert.equal(u.run('revision'),8);assert.equal(u.run('libraryUndoStack.length'),0);
 assert.equal(await u.run('undoLibraryChange()'),false);
 const final=await f.get(),row=await f.db.prepare('SELECT * FROM attachments WHERE id=?').bind('pdf').first();
 assert.equal(final.state.items.flatMap(i=>i.attachments).length,1);assert.equal(final.state.items.filter(i=>i.deletedAt).length,1);
 assert.ok(await f.bucket.get('alice/pdf'));assert.ok(row.item_id);assert.ok(final.state.items.some(i=>i.id===row.item_id&&i.deletedAt));
});

test('shared standalone alias preserves prior AI as history and marks its changed input stale',async t=>{
 const f=await fixture(t);await prepare(f);const standalone={...item('source',[file('pdf')],false),type:'attachment',ai:{status:'success',result:'Saved analysis',inputFingerprint:'old-input'},aiHistory:[]};await f.set([standalone,item('keep',[file('pdf')],false)]);
 const response=await remove(f);assert.equal(response.status,200);const result=await response.json(),trashed=result.state.items.find(x=>x.id==='source');
 assert.equal(result.trashedItemId,'source');assert.notEqual(trashed.attachments[0].id,'pdf');assert.equal(trashed.ai.status,'stale');assert.equal(trashed.ai.result,'Saved analysis');assert.equal(trashed.ai.inputFingerprint,'old-input');assert.equal(trashed.aiHistory[0].ai.status,'success');assert.equal(trashed.aiHistory[0].ai.result,'Saved analysis');
});

test('ordinary state writes cannot omit active, trashed or linked attachments',async t=>{
 const f=await fixture(t);await prepare(f);
 for(const deleted of [false,true]){
  await f.set([item('source',[file('pdf')],deleted),item('keep',[],false)]);
  const before=await f.get(),candidate=structuredClone(before.state);candidate.items=candidate.items.filter(x=>x.id!=='source');
  assert.equal((await f.call({state:candidate,revision:7},{path:'/api/state',method:'PUT'})).status,409);assert.deepEqual(await f.get(),before);assert.ok(await f.bucket.get('alice/pdf'));
 }
 const link={id:'link',kind:'link',name:'Web',url:'https://example.test/file',createdAt:at};await f.set([item('source',[link],false)]);const before=await f.get();
 assert.equal((await f.call({state:{...before.state,items:[]},revision:7},{path:'/api/state',method:'PUT'})).status,409);assert.deepEqual(await f.get(),before);
});
function connectUI(f,u,initial){
 u.ctx.initial=initial;u.ctx.bridge=async(path,options={})=>f.call(typeof options.body==='string'?JSON.parse(options.body):options.body?'synthetic bytes':undefined,{path,method:options.method||'GET',headers:options.headers});
 u.run(`sessionUser={id:'alice'};state=clone(initial.state);revision=initial.revision;globalThis.confirm=()=>true;globalThis.fetch=bridge;`);
}
test('cross-tab trash followed by upload cannot reuse an earlier undo snapshot',async t=>{
 const f=await fixture(t);await prepare(f);const u=uiFixture();connectUI(f,u,await f.get());
 assert.equal(await u.run(`updateLibraryItem('keep',x=>x.title='Edited')`),true);assert.equal(u.run('libraryUndoStack[0].afterRevision'),8);
 const removed=await remove(f,{revision:8});assert.equal(removed.status,200);const trashed=(await removed.json()).trashedItemId;
 await u.run(`uploadAttachment('keep',Object.assign(new File(),{name:'keep.txt',type:'text/plain'}))`);assert.equal(u.run('revision'),10);
 assert.equal(await u.run('undoLibraryChange()'),false);assert.equal(u.run('libraryUndoStack.length'),0);
 const final=await f.get();assert.ok(final.state.items.find(i=>i.id===trashed)?.deletedAt);assert.ok(final.state.items.find(i=>i.id==='keep').attachments.length);assert.ok(await f.bucket.get('alice/pdf'));
});
test('successful standalone upload remains in the library after attempting stale undo',async t=>{
 const f=await fixture(t);await prepare(f);const u=uiFixture();connectUI(f,u,await f.get());
 assert.equal(await u.run(`updateLibraryItem('keep',x=>x.title='Edited')`),true);
 await u.run(`uploadStandaloneFile(Object.assign(new File(),{name:'new.txt',type:'text/plain'}),'all')`);
 const before=await f.get(),uploaded=before.state.items.find(i=>i.type==='attachment');assert.ok(uploaded);
 assert.equal(await u.run('undoLibraryChange()'),false);assert.deepEqual(await f.get(),before);assert.equal((await f.call(undefined,{path:'/api/attachments/'+uploaded.attachments[0].id,method:'GET'})).status,200);
});
test('cut and paste use the original item and retain stored attachment associations',async t=>{
 const f=await fixture(t);await prepare(f);const initial=await f.get();initial.state.collections=[{id:'from',name:'From'},{id:'keep-membership',name:'Keep'},{id:'to',name:'To'}];initial.state.items[0].collectionIds=['from','keep-membership'];initial.state.items[0].note='Saved note';initial.state.items[0].ai={status:'success',result:'Saved analysis'};initial.state.items[0].versions=[{capturedAt:at,metadata:{title:'Earlier'}}];initial.state.items[0].provenance={source:'manual'};
 await f.db.prepare('UPDATE workspaces SET payload=? WHERE owner=?').bind(JSON.stringify(initial.state),'alice').run();const u=uiFixture();connectUI(f,u,await f.get());u.run(`selected='source';collection='from'`);
 assert.equal(u.run('copyLibrarySelection(true)'),true);assert.equal((await f.get()).revision,7);assert.ok(!(await f.get()).state.items[0].deletedAt);
 u.run(`collection='to'`);assert.equal(await u.run('pasteLibraryClipboard()'),true);const moved=await f.get(),source=moved.state.items.find(i=>i.id==='source');assert.equal(moved.state.items.length,2);assert.deepEqual(source.collectionIds,['keep-membership','to']);assert.deepEqual(source.attachments,[file('pdf')]);assert.equal(source.note,'Saved note');assert.equal(source.ai.status,'success');assert.deepEqual(source.versions,initial.state.items[0].versions);assert.deepEqual(source.provenance,initial.state.items[0].provenance);
 assert.equal((await f.db.prepare('SELECT item_id FROM attachments WHERE id=?').bind('pdf').first()).item_id,'source');assert.equal(await u.run('pasteLibraryClipboard()'),false);assert.equal((await f.get()).revision,8);
 assert.equal(await u.run('undoLibraryChange()'),true);assert.deepEqual((await f.get()).state.items.find(i=>i.id==='source').collectionIds,['from','keep-membership']);assert.ok(await f.bucket.get('alice/pdf'));
});
