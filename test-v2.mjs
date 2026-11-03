import {pendingTrashCleanup} from './lib/trash-purge.mjs';
import {isolatedWorkspaceGate} from './test-support/legacy-api-gate.mjs';
import {discoveryState,stageCandidates} from './lib/discovery.mjs';
import {admitCandidates,dismissCandidates} from './lib/library-admission.mjs';
import {prepareAnalysis,publicPreparation} from './lib/ai-attachments.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {runCrossrefSearch,validateCrossrefCheckpoint,crossrefRetrievalKey} from './lib/crossref.mjs';
import {secureStorage} from './lib/providers.mjs';
import {emptyState,validate,doi,mergeCrossref} from './lib/pkm.mjs';
import {reconcileManualItem,aiInput,inputFingerprint,reviewPrompt,saveReview,invalidateAI} from './lib/ai-result.mjs';

// Unit fixtures model two already-invited accounts. Real invitation/session
// authorization is exercised separately by test-auth.mjs and the D1 test below.
const authRoutes=async()=>null;
const identity=async(_env,request)=>{
 const subject=request.headers.get('oai-authenticated-user-id');if(!subject)return null;
 const email=(request.headers.get('oai-authenticated-user-email')||'').trim().toLowerCase();let name='';
 try{if(request.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8')name=decodeURIComponent(request.headers.get('oai-authenticated-user-full-name')||'')}catch{}
 return {provider:'chatgpt',subject,email,name:name||email||'个人账户'};
};
const resolveMember=async(env,request)=>{const i=await identity(env,request);return i&&['alice','bob'].includes(i.subject)?{id:i.subject,role:i.subject==='alice'?'owner':'member',active:1,email:i.email,displayName:i.name,method:i.provider}:null};
function strictOrigin(request){if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')throw Object.assign(new Error('跨站请求已拒绝'),{status:403})}

const attachment=id=>({id,name:'paper.pdf',size:5,mime:'application/octet-stream',createdAt:'2026-01-01T00:00:00.000Z'});
const item=(extra={})=>({id:'paper',title:'Original',doi:'10.1234/test',note:'My handwritten note',tags:['mine'],collectionIds:[],links:[],versions:[],attachments:[],...extra});
const state=(extra={})=>({...emptyState(),items:[item()],...extra});
const sub=(extra={})=>({id:'sub',name:'Search',query:'learning',fromDate:'2020-01-01',cadence:'daily',enabled:false,...extra});
const work=(extra={})=>({DOI:'https://doi.org/10.1234/TEST',title:['Updated'],author:[{given:'Ada',family:'Lovelace'}],published:{'date-parts':[[2024,2,3]]},type:'journal-article',abstract:'<p>Abstract</p>',...extra});

// No external dependencies, network, Cloudflare account, or model invocation.
// Evaluate the real handler with only TypeScript stripped and env/imports injected.
let source=await readFile(new URL('./lib/api.ts',import.meta.url),'utf8');
source=isolatedWorkspaceGate+source.replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
const factory=new Function('pendingTrashCleanup','env','emptyState','validate','mergeCrossref','fetch','secureStorage','authRoutes','identity','resolveMember','strictOrigin','reconcileManualItem','aiInput','inputFingerprint','reviewPrompt','saveReview','invalidateAI','prepareAnalysis','publicPreparation','runCrossrefSearch','validateCrossrefCheckpoint','sharedCrossrefFetch','discoveryState','stageCandidates','admitCandidates','dismissCandidates','crossrefRetrievalKey',stripTypeScriptTypes(source)+'\nreturn handle;');
function fixture(initial=state(),fetcher=async()=>{throw Error('Network disabled in tests')}){
 const spaces=new Map([['alice',{payload:JSON.stringify(initial),revision:0}]]),attachments=new Map(),objects=new Map();
 let forceConflict=false;
 const DB={prepare(sql){return {bind(...args){return {
 async first(){if(sql.startsWith('SELECT COUNT(*) AS count FROM attachments'))return {count:[...attachments.values()].filter(a=>a.owner===args[0]&&a.item_id==='').length};if(sql.startsWith('SELECT payload'))return structuredClone(spaces.get(args[0])||null);if(sql.startsWith('SELECT * FROM attachments')){const a=attachments.get(args[0]);return a?.owner===args[1]?structuredClone(a):null}throw Error(sql)},
 async run(){if(sql.startsWith('INSERT OR IGNORE INTO workspaces')){if(!spaces.has(args[0]))spaces.set(args[0],{payload:args[1],revision:0});return {meta:{changes:1}}}
 if(sql.startsWith('UPDATE workspaces')){const r=spaces.get(args[2]);if(forceConflict){forceConflict=false;r.revision++}if(r.revision!==args[3])return {meta:{changes:0}};r.payload=args[0];r.revision++;return {meta:{changes:1}}}
 if(sql.startsWith('INSERT INTO attachments')){const keys=['id','owner','item_id','object_key','name','size','mime','created_at'];attachments.set(args[0],Object.fromEntries(keys.map((k,i)=>[k,args[i]])));return {meta:{changes:1}}}
 if(sql.startsWith('DELETE FROM attachments')){const a=attachments.get(args[0]);if(a?.owner===args[1])attachments.delete(args[0]);return {meta:{changes:1}}}throw Error(sql)
 }}}}}};
 const BUCKET={async put(k,b){objects.set(k,b)},async get(k){return objects.has(k)?{body:objects.get(k)}:null},async delete(k){objects.delete(k)}};
 const handle=factory(pendingTrashCleanup,{DB,BUCKET},emptyState,validate,mergeCrossref,fetcher,secureStorage,authRoutes,identity,resolveMember,strictOrigin,reconcileManualItem,aiInput,inputFingerprint,reviewPrompt,saveReview,invalidateAI,prepareAnalysis,publicPreparation,runCrossrefSearch,validateCrossrefCheckpoint,(_db,...args)=>fetcher(...args),discoveryState,stageCandidates,admitCandidates,dismissCandidates,crossrefRetrievalKey);
 return {spaces,attachments,objects,conflict(){forceConflict=true},async call(path='/api/state',method='GET',body,owner='alice',headers={}){const h=new Headers({'content-type':'application/json',...(!['GET','HEAD'].includes(method)?{origin:'https://example.test'}:{})});for(const [key,value]of Object.entries(headers)){if(value===null)h.delete(key);else h.set(key,value)}if(owner)h.set('oai-authenticated-user-id',owner);return handle(new Request('https://example.test'+path,{method,headers:h,body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)}))}};
}

test('validate accepts a minimal valid state and deep-clones it',()=>{const s=state();const v=validate(s);assert.deepEqual(v,s);v.items[0].note='other';assert.notEqual(v.items[0].note,s.items[0].note)});
test('validate rejects structural, duplicate-ID, URL, category and enabled-scheduler errors',()=>{for(const s of [null,{},state({schemaVersion:1}),state({items:[item(),item()]}),state({items:[item({url:'javascript:alert(1)'})]}),state({items:[item({collectionIds:['missing']})]}),state({subscriptions:[sub({enabled:true})]})])assert.throws(()=>validate(s),e=>e.status===400)});
test('DOI normalization deduplicates Crossref results and metadata versions preserve manual content',()=>{const s=state();const r=mergeCrossref(s,[work(),work()], 'sub','2026-01-01T00:00:00.000Z');assert.deepEqual(r,{added:0,updated:1,total:2});assert.equal(s.items.length,1);assert.equal(s.items[0].note,'My handwritten note');assert.deepEqual(s.items[0].tags,['mine']);assert.equal(s.items[0].versions[0].metadata.title,'Original');assert.equal(s.items[0].ai.status,'not_connected');assert.equal(doi(' DOI:10.1234/TEST '),'10.1234/test')});
test('Crossref new records deduplicate within a response and cap metadata history at 20',()=>{const s=emptyState();mergeCrossref(s,[work(),work()],'sub','2026-01-01T00:00:00.000Z');assert.equal(s.items.length,1);for(let i=0;i<25;i++)mergeCrossref(s,[work({title:['Title '+i]})],'sub','2026-01-01T00:00:00.000Z');assert.equal(s.items[0].versions.length,20)});
test('API denies missing identity, uninvited identities and missing/cross-origin writes; invited users have separate state',async()=>{const f=fixture();assert.equal((await f.call('/api/state','GET',undefined,null)).status,401);assert.equal((await f.call('/api/state','GET',undefined,'uninvited')).status,403);for(const origin of [null,'https://evil.test'])assert.equal((await f.call('/api/state','PUT',{state:state(),revision:0},'alice',{origin})).status,403);assert.deepEqual((await (await f.call('/api/state','GET',undefined,'bob')).json()).state,emptyState())});
test('state import cannot forge attachment references or AI evidence and preserves original evidence',async()=>{const original=state({items:[item({attachments:[attachment('real')],ai:{status:'not_connected',reason:'real'}})]});const f=fixture(original),next=state({items:[item({attachments:[attachment('forged')],ai:{status:'success',summary:'fake'}}),item({id:'new',attachments:[attachment('foreign')],ai:{status:'success'}})]});const response=await f.call('/api/state','PUT',{state:next,revision:0});assert.equal(response.status,200);const {state:s}=await response.json();assert.deepEqual(s.items[0].attachments,[attachment('real')]);assert.deepEqual(s.items[0].ai,original.items[0].ai);assert.deepEqual(s.items[1].attachments,[]);assert.deepEqual(s.items[1].ai,{status:'not_connected'})});
test('CAS rejects stale revisions and actual write races without overwriting state',async()=>{const f=fixture();assert.equal((await f.call('/api/state','PUT',{state:state(),revision:5})).status,409);f.conflict();assert.equal((await f.call('/api/state','PUT',{state:state({items:[item({title:'Changed'})]}),revision:0})).status,409);assert.equal(JSON.parse(f.spaces.get('alice').payload).items[0].title,'Original')});
test('attachment upload and download isolate users and sanitize filename',async()=>{const f=fixture();const response=await f.call('/api/attachments?itemId=paper','POST','hello','alice',{'x-filename':encodeURIComponent('../evil\n.html')});assert.equal(response.status,200);const {attachment:a}=await response.json();assert.equal(a.name,'.._evil_.html');const get=await f.call('/api/attachments/'+a.id);assert.equal(get.status,200);assert.equal(await get.text(),'hello');assert.equal(get.headers.get('content-type'),'application/octet-stream');assert.equal((await f.call('/api/attachments/'+a.id,'GET',undefined,'bob')).status,404);assert.equal((await f.call('/api/attachments/'+a.id,'GET',undefined,null)).status,401);assert.equal((await f.call('/api/attachments/'+a.id,'GET',undefined,'uninvited')).status,403);assert.equal((await f.call('/api/attachments/'+a.id,'GET',undefined,'alice',{'X-PKM-User':'bob'})).status,409);assert.equal(get.headers.get('Content-Security-Policy'),"default-src 'none'; sandbox")});
test('attachment CAS failure cleans both object and attachment record',async()=>{const f=fixture();f.conflict();assert.equal((await f.call('/api/attachments?itemId=paper','POST','hello')).status,409);assert.equal(f.objects.size,0);assert.equal(f.attachments.size,0)});
test('AI route honestly reports unavailable without calling model',async()=>{const f=fixture();const r=await f.call('/api/ai','POST',{itemId:'paper'});assert.equal(r.status,503);assert.equal((await r.json()).status,'not_connected');assert.equal((await f.call('/api/ai','POST',{itemId:'missing'})).status,404)});

// Regression checks intentionally require rejecting malformed imports.
// Failures here identify validation gaps, rather than blessing invalid data.
for(const [name,s] of [
 ['non-array falsy tags',state({items:[item({tags:false})]})],
 ['malformed link elements',state({items:[item({links:[null,42]})]})],
 ['malformed version elements',state({items:[item({versions:[null]})]})],
 ['missing topic label',state({topics:[{id:'t'}]})],
 ['dangling graph endpoints',state({edges:[{id:'e',source:'missing',target:'also-missing'}]})],
 ['malformed run records',state({runs:[null]})],
 ['invalid calendar date',state({subscriptions:[sub({fromDate:'2026-99-99'})]})],
 ['invalid incremental checkpoint',state({subscriptions:[sub({lastSuccess:'not-a-date'})]})],
])test('validate rejects '+name,()=>assert.throws(()=>validate(s),e=>e.status===400));

test('valid topic, relationship, paper link and metadata round-trip',()=>{const s=state({topics:[{id:'t1',title:'One',level:0,field:'',note:'',question:''},{id:'t2',title:'Two',level:4}],edges:[{id:'edge',from:'t1',to:'t2',relation:'补充'}],items:[item({links:[{topic:'t1',relation:'迁移'}]})]});mergeCrossref(s,[work()],'sub','2026-01-01T00:00:00.000Z');assert.deepEqual(validate(s),s)});

test('PUT preserves authoritative subscription checkpoints and run records',async()=>{const at='2026-01-01T00:00:00.000Z';const run={id:'real-run',subscriptionId:'sub',status:'success',at,added:1,updated:0,total:1};const initial=state({subscriptions:[sub({lastSuccess:at,lastAttempt:at})],runs:[run]});const f=fixture(initial);const next=state({subscriptions:[sub({lastSuccess:'bad'}),sub({id:'new-sub',lastSuccess:at})],runs:[null]});const r=await f.call('/api/state','PUT',{state:next,revision:0});assert.equal(r.status,200);const {state:s}=await r.json();assert.deepEqual(s.runs,[run]);assert.equal(s.subscriptions[0].lastSuccess,at);assert.equal(s.subscriptions[1].lastSuccess,undefined)});

test('real local Miniflare D1/R2 integration: identity, state, CAS, attachment persistence and isolation',async()=>{
 const {build}=await import('esbuild');const {Miniflare}=await import('miniflare');
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const tmp=await mkdtemp(join(tmpdir(),'pkm-integration-'));
 let mf;
 try{
  await build({stdin:{contents:"import { handle } from './lib/api.ts'; export default { fetch: handle };",resolveDir:process.cwd(),sourcefile:'entry.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',external:['cloudflare:workers','node:*'],outfile:join(tmp,'worker.mjs')});
  mf=new Miniflare({modules:[{type:'ESModule',path:join(tmp,'worker.mjs'),contents:await readFile(join(tmp,'worker.mjs'),'utf8')}],modulesRoot:tmp,d1Databases:['DB'],r2Buckets:['BUCKET'],compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat']});
  const db=await mf.getD1Database('DB');for(const migration of (await readdir(new URL('./drizzle/',import.meta.url))).filter(name=>name.endsWith('.sql')).sort())for(const stmt of (await readFile(new URL('./drizzle/'+migration,import.meta.url),'utf8')).split('--> statement-breakpoint'))if(stmt.trim())await db.prepare(stmt.trim()).run();
  for(const member of ['alice','bob'])await db.batch([
   db.prepare('INSERT INTO members(id,role,active,created_at) VALUES(?,?,1,?)').bind(member,member==='alice'?'owner':'member',Date.now()),
   db.prepare('INSERT INTO identities(id,member_id,provider,subject,email) VALUES(?,?,?,?,?)').bind('chatgpt:'+member,member,'chatgpt',member,member+'@example.test')
  ]);
  const call=(path='/api/state',method='GET',body,owner='alice',extra={})=>mf.dispatchFetch('https://example.test'+path,{method,headers:{'content-type':'application/json',...(!['GET','HEAD'].includes(method)?{origin:'https://example.test'}:{}),...(owner?{'oai-authenticated-user-id':owner}:{}),...extra},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
  assert.equal((await call('/api/state','GET',undefined,null)).status,401);
  assert.equal((await call('/api/state','GET',undefined,'uninvited')).status,403);
  const initial=await (await call()).json();assert.equal(initial.revision,0);assert.deepEqual(initial.state,emptyState());
  const put=await call('/api/state','PUT',{state:state(),revision:0});assert.equal(put.status,200);assert.equal((await put.json()).revision,1);
  assert.equal((await call('/api/state','PUT',{state:state(),revision:0})).status,409);
  const got=await(await call()).json();assert.equal(got.state.items[0].note,'My handwritten note');assert.equal(got.revision,1);
  const uploaded=await call('/api/attachments?itemId=paper','POST','real local content','alice',{'x-filename':'paper.txt'});assert.equal(uploaded.status,200);const result=await uploaded.json();assert.equal(result.revision,2);const id=result.attachment.id;
  const downloaded=await call('/api/attachments/'+id);assert.equal(downloaded.status,200);assert.equal(await downloaded.text(),'real local content');assert.equal((await call('/api/attachments/'+id,'GET',undefined,'bob')).status,404);
  assert.deepEqual((await(await call('/api/state','GET',undefined,'bob')).json()).state,emptyState());
  const row=await db.prepare('SELECT * FROM attachments WHERE id=?').bind(id).first();assert.equal(row.owner,'alice');assert.equal(row.size,18);
  const bucket=await mf.getR2Bucket('BUCKET');assert.equal(await(await bucket.get(row.object_key)).text(),'real local content');
 }finally{if(mf)await mf.dispose();await rm(tmp,{recursive:true,force:true})}
});


test('malformed API bodies and subscription entries receive 400',async()=>{const f=fixture();for(const body of ['null','[]','42'])assert.equal((await f.call('/api/state','PUT',body)).status,400);assert.equal((await f.call('/api/state','PUT',{state:state({subscriptions:[null]}),revision:0})).status,400)});
test('changing subscription query resets incremental checkpoint but keeps rate limit timestamp',async()=>{const at='2026-01-01T00:00:00.000Z';const f=fixture(state({subscriptions:[sub({lastSuccess:at,lastAttempt:at,lastRun:at})]}));const r=await f.call('/api/state','PUT',{state:state({subscriptions:[sub({query:'new query'})]}),revision:0});assert.equal(r.status,200);const {state:s}=await r.json();assert.equal(s.subscriptions[0].lastSuccess,undefined);assert.equal(s.subscriptions[0].lastRun,undefined);assert.equal(s.subscriptions[0].lastAttempt,at)});
test('mock Crossref complete discovery preserves source-backed library metadata and advances checkpoint',async()=>{
 const initial=emptyState();
 // Establish a previously admitted source-backed record. Discovery must never refresh it.
 mergeCrossref(initial,[work({title:['Original']})],'sub','2026-01-01T00:00:00.000Z');
 initial.items[0].note='My handwritten note';initial.items[0].tags=['mine'];initial.subscriptions=[sub()];
 const f=fixture(initial,async()=>Response.json({message:{items:[work()], 'total-results':1}}));
 const r=await f.call('/api/search','POST',{subscriptionId:'sub'});assert.equal(r.status,200);
 const {state:s,revision,result}=await r.json();assert.equal(revision,3);assert.deepEqual(s.items,initial.items);assert.equal(s.discovery.candidates.length,0);assert.equal(result.duplicates,1);assert.equal(result.libraryAdded,0);assert.ok(s.subscriptions[0].lastSuccess);assert.equal(s.runs[0].status,'success');assert.equal((await f.call('/api/search','POST',{subscriptionId:'sub'})).status,429);
});
test('mock Crossref preserves populated legacy/manual metadata without a source baseline',async()=>{
 const initial=state({subscriptions:[sub()]});const f=fixture(initial,async()=>Response.json({message:{items:[work()], 'total-results':1}}));
 const r=await f.call('/api/search','POST',{subscriptionId:'sub'});assert.equal(r.status,200);
 const {state:s,result}=await r.json();assert.deepEqual(s.items,initial.items);assert.equal(s.discovery.candidates.length,0);assert.equal(result.duplicates,1);assert.equal(result.libraryAdded,0);assert.ok(s.subscriptions[0].lastSuccess);assert.equal(s.runs[0].status,'success');
});
test('mock Crossref partial result does not advance checkpoint; failure records honest error',async()=>{const partial=fixture(state({subscriptions:[sub()]}),async()=>Response.json({message:{items:Array.from({length:100},()=>work()),'next-cursor':'mock-cursor', 'total-results':101}}));const r=await partial.call('/api/search','POST',{subscriptionId:'sub'});assert.equal(r.status,200);const {state:s}=await r.json();assert.equal(s.subscriptions[0].lastSuccess,undefined);assert.equal(s.runs[0].status,'partial');const failure=fixture(state({subscriptions:[sub()]}),async()=>new Response('',{status:503}));const failed=await failure.call('/api/search','POST',{subscriptionId:'sub'});assert.equal(failed.status,200);const failedResult=await failed.json();assert.equal(failedResult.result.status,'error');assert.equal(failedResult.result.complete,false);assert.ok(failedResult.result.retryAt);const saved=JSON.parse(failure.spaces.get('alice').payload);assert.equal(saved.items[0].title,'Original');assert.equal(saved.runs[0].status,'error');assert.equal(saved.subscriptions[0].lastSuccess,undefined)});

test('session endpoint returns real encoded display name and platform paths without storage writes',async()=>{const f=fixture();const r=await f.call('/api/session','GET',undefined,'alice',{'oai-authenticated-user-email':'alice@example.com','oai-authenticated-user-full-name':encodeURIComponent('用户 <script>'),'oai-authenticated-user-full-name-encoding':'percent-encoded-utf-8'});const d=await r.json();assert.equal(d.user.displayName,'用户 <script>');assert.equal(d.user.email,'alice@example.com');assert.equal(d.signOutPath,'/signout-with-chatgpt?return_to=%2F');assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(f.spaces.get('alice').revision,0);assert.equal((await f.call('/api/session','GET',undefined,'')).status,401)});
test('malformed name falls back safely and stale account writes are rejected',async()=>{const f=fixture();const r=await f.call('/api/session','GET',undefined,'alice',{'oai-authenticated-user-email':'alice@example.com','oai-authenticated-user-full-name':'%invalid','oai-authenticated-user-full-name-encoding':'percent-encoded-utf-8'});assert.equal((await r.json()).user.displayName,'alice@example.com');const changed=await f.call('/api/state','PUT',{state:state(),revision:0},'bob',{'x-pkm-user':'alice'});assert.equal(changed.status,409);assert.equal((await changed.json()).code,'account_changed');assert.equal(f.spaces.has('bob'),false)});

test('candidate review is scoped to the authenticated workspace owner',async()=>{
 const initial=state({subscriptions:[sub()]});const f=fixture(initial,async()=>Response.json({message:{items:[work({DOI:'10.1234/new'})]}}));
 const searched=await(await f.call('/api/search','POST',{subscriptionId:'sub'})).json();const candidate=searched.state.discovery.candidates[0];
 assert.equal((await(await f.call('/api/discovery','GET',undefined,'bob')).json()).candidates.length,0);
 const denied=await f.call('/api/discovery/import','POST',{revision:0,candidateIds:[candidate.id]},'bob');assert.equal(denied.status,409);assert.equal(f.spaces.has('bob'),false);
 const imported=await(await f.call('/api/discovery/import','POST',{revision:searched.revision,candidateIds:[candidate.id]})).json();assert.equal(imported.result.added,1);
 assert.equal(JSON.parse(f.spaces.get('alice').payload).items.length,2);
});

test('notes are optional Markdown records with strict fields and size limits',()=>{const at='2026-11-03T00:00:00.000Z',base=()=>({...emptyState(),notes:[{id:'n1',body:'# Hi\n\n- [ ] task',createdAt:at,updatedAt:at}]});assert.equal(validate(base()).notes[0].body,'# Hi\n\n- [ ] task');assert.equal(validate(emptyState()).notes,undefined);for(const bad of [s=>{s.notes='x'},s=>{s.notes[0].title='extra'},s=>{s.notes[0].body=1},s=>{s.notes[0].body='x'.repeat(200001)},s=>{s.notes[0].updatedAt='yesterday'},s=>{s.notes.push({...s.notes[0]})},s=>{s.notes=Array.from({length:2001},(_,i)=>({id:'n'+i,body:'',createdAt:at,updatedAt:at}))}]){const s=base();bad(s);assert.throws(()=>validate(s),e=>e.status===400)}});
test('notes survive a workspace PUT and GET unchanged',async()=>{const f=fixture(emptyState()),at='2026-11-03T00:00:00.000Z',notes=[{id:'n1',body:'# 标题\n\n正文',createdAt:at,updatedAt:at}];const put=await f.call('/api/state','PUT',{state:{...emptyState(),notes},revision:0});assert.equal(put.status,200);assert.deepEqual((await (await f.call('/api/state','GET')).json()).state.notes,notes)});
