import {pendingTrashCleanup} from './lib/trash-purge.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {Miniflare} from 'miniflare';
import * as operations from './lib/workspace-operations.mjs';
import {emptyState,validate} from './lib/pkm.mjs';
import {discoveryState,stageCandidates} from './lib/discovery.mjs';
import {reconcileManualItem,invalidateAI} from './lib/ai-result.mjs';
import {handleResearchRequest} from './lib/research-sessions.mjs';
import {readCompactCss} from './scripts/compact-css.mjs';
const wait=()=>{let resolve;return {promise:new Promise(r=>resolve=r),resolve:v=>resolve(v)}};
const seed=()=>({...emptyState(),topics:[{id:'t',title:'Synthetic topic',level:1}],items:[{id:'doc',title:'Synthetic document',abstract:'Text',tags:[],links:[],collectionIds:[],attachments:[],versions:[]}],collections:[{id:'c',name:'Synthetic collection'}],subscriptions:[{id:'s',name:'Synthetic search',query:'synthetic',fromDate:'2020-01-01',cadence:'weekly',enabled:false}],runs:[{id:'r',subscriptionId:'s',status:'success',at:'2026-01-01T00:00:00.000Z'}]});
async function fixture(t,overrides={}){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB'],r2Buckets:['BUCKET']});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB'),realBucket=await mf.getR2Bucket('BUCKET');for(const file of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){for(const sql of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run()}
 const env={DB:db,BUCKET:realBucket};const deps={pendingTrashCleanup,env,emptyState,validate,discoveryState,stageCandidates,reconcileManualItem,invalidateAI,...operations,authRoutes:async()=>null,resolveMember:async(_e,r)=>{const id=r.headers.get('x-test-owner');return ['alice','alice2','a/b'].includes(id)?{id}:null},identity:async()=>null,strictOrigin:r=>{if(r.headers.get('origin')!==new URL(r.url).origin||r.headers.get('sec-fetch-site')==='cross-site')throw Object.assign(new Error('Origin denied'),{status:403})},secureStorage:()=>true,handleResearchRequest,planResearch:x=>x,runResearchSearch:async()=>({candidates:[],sources:[]}),...overrides};
 let source=await readFile('lib/api.ts','utf8');source=source.replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');const handle=new Function(...Object.keys(deps),stripTypeScriptTypes(source)+'\nreturn handle;')(...Object.values(deps));
 const set=async(owner,state=seed(),revision=7)=>db.prepare('INSERT OR REPLACE INTO workspaces(owner,payload,revision,updated_at) VALUES(?,?,?,?)').bind(owner,JSON.stringify(state),revision,new Date().toISOString()).run();
 const get=async(owner='alice')=>{const row=await db.prepare('SELECT * FROM workspaces WHERE owner=?').bind(owner).first();return {state:JSON.parse(row.payload),revision:row.revision}};
 const call=(path='/api/workspace/purge',method='GET',body,owner='alice',headers={})=>handle(new Request('https://example.test'+path,{method,headers:{'content-type':'application/json','x-test-owner':owner,origin:'https://example.test',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}));
 await set('alice');await set('alice2');return {env,db,bucket:realBucket,set,get,call,handle};
}
async function drainCount(f,owner='alice'){return (await f.db.prepare('SELECT COUNT(*) AS count FROM workspace_operations WHERE owner=?').bind(owner).first()).count}
async function until(predicate){for(let n=0;n<100;n++){if(await predicate())return;await new Promise(r=>setTimeout(r,5))}throw Error('test operation did not reach barrier')}

test('retired destructive routes return 404 without changing owner data',async t=>{
 const f=await fixture(t),before=await f.get();
 for(const path of ['/api/workspace/purge','/api/library/cleanup'])for(const method of ['GET','POST','DELETE'])assert.equal((await f.call(path,method,method==='GET'?undefined:{confirmed:true,revision:7})).status,404);
 assert.deepEqual(await f.get(),before);assert.deepEqual(await f.get('alice2'),before);assert.equal(await drainCount(f),0);
});
test('permanent-clear UI and destructive implementation are absent; migrations are retained',async()=>{
 const [app,css,api,files]=await Promise.all([readFile('ui/app.js','utf8'),Promise.resolve(readCompactCss('ui/style.css')),readFile('lib/api.ts','utf8'),readdir('lib')]);
 assert.doesNotMatch(app,/workspacePurge|WorkspacePurge|LibraryCleanup|清理检索导入|永久清空|\/api\/workspace\/purge/);assert.doesNotMatch(css,/workspace-purge|purge-destructive/);assert.doesNotMatch(api,/previewWorkspacePurge|purgeWorkspace|\/api\/workspace\/purge/);assert.ok(!files.includes('workspace-purge.mjs'));assert.ok(!files.includes('library-cleanup.mjs'));assert.ok((await readdir('drizzle')).includes('0005_workspace_purge.sql'));
});
test('persisted epoch guards isolate owners, reject blocked and old operations, and release exact leases',async t=>{
 const f=await fixture(t),a=await operations.beginWorkspaceOperation(f.db,'alice'),b=await operations.beginWorkspaceOperation(f.db,'alice2');
 await operations.assertWorkspaceOperation(f.db,a);await f.db.prepare('UPDATE workspace_guards SET epoch=epoch+1,blocked=1 WHERE owner=?').bind('alice').run();
 await assert.rejects(()=>operations.assertWorkspaceOperation(f.db,a),{status:409});await assert.rejects(()=>operations.beginWorkspaceOperation(f.db,'alice'),{status:409});await operations.assertWorkspaceOperation(f.db,b);
 await operations.endWorkspaceOperation(f.db,{...a,owner:'alice2'});assert.equal(await drainCount(f),1);await operations.endWorkspaceOperation(f.db,a);assert.equal(await drainCount(f),0);assert.equal(await drainCount(f,'alice2'),1);
 await f.db.prepare('UPDATE workspace_guards SET blocked=0 WHERE owner=?').bind('alice').run();await assert.rejects(()=>operations.assertWorkspaceOperation(f.db,a),{status:409});const fresh=await operations.beginWorkspaceOperation(f.db,'alice');assert.equal(fresh.epoch,a.epoch+1);await operations.assertWorkspaceOperation(f.db,fresh);await operations.endWorkspaceOperation(f.db,fresh);await operations.endWorkspaceOperation(f.db,b);
});
test('workspace writes retain monotonic revision and reject pre-cleanup stale clients',async t=>{
 const f=await fixture(t);await f.set('alice',emptyState(),9);const stale=await f.call('/api/state','PUT',{state:seed(),revision:7});assert.equal(stale.status,409);assert.equal((await f.get()).state.items.length,0);
 const next=await f.call('/api/state','PUT',{state:seed(),revision:9});assert.equal(next.status,200);assert.equal((await next.json()).revision,10);assert.equal((await f.get('alice2')).revision,7);assert.equal(await drainCount(f),0);
});
test('epoch change while request body is pending rejects old write and drains lease',async t=>{
 const f=await fixture(t),gate=wait(),request={url:'https://example.test/api/state',method:'PUT',headers:new Headers({'x-test-owner':'alice',origin:'https://example.test'}),text:()=>gate.promise};
 const pending=f.handle(request);await until(async()=>await drainCount(f)===1);await f.db.prepare('UPDATE workspace_guards SET epoch=epoch+1 WHERE owner=?').bind('alice').run();gate.resolve(JSON.stringify({state:seed(),revision:7}));assert.equal((await pending).status,409);assert.equal((await f.get()).revision,7);assert.equal(await drainCount(f),0);
});
test('auth and Origin failures never acquire a mutation lease',async t=>{
 const f=await fixture(t);assert.equal((await f.call('/api/state','PUT',{state:seed(),revision:7},'stranger')).status,401);assert.equal((await f.call('/api/state','PUT',{state:seed(),revision:7},'alice',{origin:'https://other.test'})).status,403);assert.equal(await drainCount(f),0);
});

test('only the current generated app is served, with no retired bulk cleanup controls',async()=>{
 const app=await readFile('ui/app.js','utf8'),files=(await readdir('public')).filter(name=>/^app\.[a-f0-9]{16}\.js$/.test(name));assert.equal(files.length,1);assert.equal(await readFile('public/'+files[0],'utf8'),app);assert.doesNotMatch(app,/openLibraryCleanup|submitLibraryCleanup|openWorkspacePurge|submitWorkspacePurge/);const generated=await readFile('lib/ui.ts','utf8');assert.ok(generated.includes(files[0]));
});
