import {isolatedWorkspaceGate} from './test-support/legacy-api-gate.mjs';
import {enrichCandidates,confirmCandidateType} from './lib/literature-evidence.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {Miniflare} from 'miniflare';
import {discoveryState,stageCandidates} from './lib/discovery.mjs';
import {admitCandidates,dismissCandidates} from './lib/library-admission.mjs';
import {emptyState,validate,mergeCrossref} from './lib/pkm.mjs';
import {runCrossrefSearch,validateCrossrefCheckpoint,crossrefRetrievalKey} from './lib/crossref.mjs';
import {reconcileManualItem} from './lib/ai-result.mjs';
// Isolated local D1 and synthetic public metadata. Production authentication is tested separately.
async function fixture(fetcher){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']});
 const db=await mf.getD1Database('DB');
 await db.prepare('CREATE TABLE workspaces(owner TEXT PRIMARY KEY,payload TEXT,revision INTEGER,updated_at TEXT)').run();
 const state=emptyState();state.subscriptions=[{id:'sub',name:'Mock',query:'mock research',fromDate:'2026-01-01',cadence:'daily',enabled:false}];
 await db.prepare('INSERT INTO workspaces VALUES(?,?,0,?)').bind('test-owner',JSON.stringify(state),'now').run();
 let src=await readFile('lib/api.ts','utf8');src=isolatedWorkspaceGate+src.replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
 const names=['env','emptyState','validate','mergeCrossref','runCrossrefSearch','validateCrossrefCheckpoint','sharedCrossrefFetch','authRoutes','identity','resolveMember','strictOrigin','reconcileManualItem','discoveryState','stageCandidates','admitCandidates','dismissCandidates','crossrefRetrievalKey','enrichCandidates','confirmCandidateType','evidenceFetch'];
 const handle=new Function(...names,stripTypeScriptTypes(src)+'\nreturn handle;')({DB:db,BUCKET:{}},emptyState,validate,mergeCrossref,runCrossrefSearch,validateCrossrefCheckpoint,(_db,...args)=>fetcher(...args),async()=>null,async()=>null,async()=>({id:'test-owner'}),()=>{},reconcileManualItem,discoveryState,stageCandidates,admitCandidates,dismissCandidates,crossrefRetrievalKey,enrichCandidates,confirmCandidateType,async(_db,url)=>(await fetcher(url)).text());
 const call=(path,body,method='POST')=>handle(new Request('https://example.test'+path,{method,headers:{'content-type':'application/json',origin:'https://example.test'},...(method==='GET'?{}:{body:JSON.stringify(body)})}));
 const read=async()=>{const row=await db.prepare('SELECT * FROM workspaces').first();return {state:JSON.parse(row.payload),revision:row.revision}};
 const unthrottle=async()=>{const data=await read();delete data.state.subscriptions[0].lastAttempt;await db.prepare('UPDATE workspaces SET payload=?').bind(JSON.stringify(data.state)).run()};
 return {db,read,call,unthrottle,close:()=>mf.dispose()};
}
const works=(start,n=100)=>Array.from({length:n},(_,i)=>({DOI:'10.1234/mock-'+(start+i),title:['Paper '+(start+i)]}));
const page=(start,n=100)=>Response.json({message:{items:works(start,n),'next-cursor':'cursor-'+start,'total-results':1}});
test('API saves 300 candidates without library import and checkpoint together; continues cursor and advances only upon short page',async()=>{let count=0;const urls=[];const f=await fixture(async url=>{urls.push(new URL(url));return count<3?page((count++)*100):page(299,2)});try{
 let r=await f.call('/api/search',{subscriptionId:'sub',checkpoint:{complete:true},watermark:'2099'});assert.equal(r.status,200);let d=await r.json();assert.equal(d.state.discovery.candidates.length,300);assert.equal(d.state.items.length,0);assert.equal(d.result.complete,false);assert.equal(d.result.progress.pages,3);assert.equal(d.state.subscriptions[0].lastSuccess,undefined);const bound=d.state.subscriptions[0].searchProgress.windowUntil;assert.equal(d.revision,5);
 await f.unthrottle();r=await f.call('/api/search',{subscriptionId:'sub'});assert.equal(r.status,200);d=await r.json();assert.equal(d.state.discovery.candidates.length,301);assert.equal(d.state.items.length,0);assert.equal(d.result.complete,true);assert.equal(d.state.subscriptions[0].lastSuccess,bound);assert.equal(urls[3].searchParams.get('cursor'),'cursor-200');assert.equal(d.result.added,1);
 }finally{await f.close()}});
test('first-page error preserves fixed window and Retry-After without false success',async()=>{const f=await fixture(async()=>new Response('busy',{status:503,headers:{'retry-after':'60'}}));try{const r=await f.call('/api/search',{subscriptionId:'sub'});assert.equal(r.status,200);const d=await r.json();assert.equal(d.result.status,'error');assert.equal(d.result.complete,false);assert.ok(d.result.retryAt);assert.equal(d.state.subscriptions[0].lastSuccess,undefined);assert.equal(d.state.subscriptions[0].searchProgress.pending[0].cursor,'*');assert.equal(d.state.items.length,0)}finally{await f.close()}});
test('successful page survives next request failure and resumes its cursor',async()=>{let count=0;const f=await fixture(async()=>{if(count++===0)return page(0);throw Error('offline')});try{const r=await f.call('/api/search',{subscriptionId:'sub'});assert.equal(r.status,200);const d=await r.json();assert.equal(d.state.discovery.candidates.length,100);assert.equal(d.state.items.length,0);assert.equal(d.state.subscriptions[0].searchProgress.pending[0].cursor,'cursor-0');assert.equal(d.result.status,'error');assert.equal(d.result.added,100)}finally{await f.close()}});
test('generic state save cannot forge progress; query edit resets all success evidence',async()=>{const f=await fixture(async()=>page(0,1));try{await f.call('/api/search',{subscriptionId:'sub'});let d=await f.read();const checkpoint=d.state.subscriptions[0].searchProgress;d.state.subscriptions[0].searchProgress={forged:true};let r=await f.call('/api/state',d,'PUT');assert.equal(r.status,200);d=await r.json();assert.deepEqual(d.state.subscriptions[0].searchProgress,checkpoint);d.state.subscriptions[0].query='new query';d.state.subscriptions[0].searchProgress=checkpoint;d.state.subscriptions[0].lastSuccess='2099-01-01T00:00:00Z';r=await f.call('/api/state',d,'PUT');assert.equal(r.status,200);d=await r.json();assert.equal(d.state.subscriptions[0].searchProgress,undefined);assert.equal(d.state.subscriptions[0].lastSuccess,undefined)}finally{await f.close()}});
test('CAS conflict aborts without overwriting intervening edits or advancing checkpoint',async()=>{let count=0;let f;f=await fixture(async()=>{if(count++===0)return page(0);await f.db.prepare('UPDATE workspaces SET revision=revision+1').run();return page(100)});try{const r=await f.call('/api/search',{subscriptionId:'sub'});assert.equal(r.status,409);const d=await f.read();assert.equal(d.state.discovery.candidates.length,100);assert.equal(d.state.items.length,0);assert.equal(d.state.subscriptions[0].searchProgress.pages,1);assert.equal(d.state.subscriptions[0].lastSuccess,undefined)}finally{await f.close()}});

test('selected import is explicit and revision checked; generic PUT cannot forge candidates or provenance',async()=>{const f=await fixture(async()=>page(0,2));try{
 let r=await f.call('/api/search',{subscriptionId:'sub'}),d=await r.json();const ids=d.state.discovery.candidates.map(c=>c.id);
 r=await f.call('/api/discovery/import',{revision:d.revision-1,candidateIds:[ids[0]]});assert.equal(r.status,409);
 r=await f.call('/api/discovery/import',{revision:d.revision,candidateIds:[ids[0]]});d=await r.json();assert.equal(d.state.items.length,1);assert.equal(d.state.discovery.candidates.length,1);assert.equal(d.result.added,1);
 d.state.discovery.candidates=[];d.state.items[0].provenance={source:'fake'};r=await f.call('/api/state',d,'PUT');d=await r.json();assert.equal(d.state.discovery.candidates.length,1);assert.equal(d.state.items[0].provenance.source,'Crossref');
 }finally{await f.close()}});
test('candidate capacity does not commit overflow page or advance its checkpoint',async()=>{let count=0;const f=await fixture(async()=>page((count++)*100));try{
 await f.call('/api/search',{subscriptionId:'sub'});await f.unthrottle();const r=await f.call('/api/search',{subscriptionId:'sub'});assert.equal(r.status,409);const d=await f.read();assert.equal(d.state.discovery.candidates.length,500);assert.equal(d.state.subscriptions[0].searchProgress.pages,5);assert.equal(d.state.subscriptions[0].lastSuccess,undefined);assert.equal(d.state.items.length,0);
 }finally{await f.close()}});

test('manual enrichment and confirmation are CAS-scoped; forged client DOI ignored',async()=>{
 const calls=[];const f=await fixture(async u=>{calls.push(String(u));return new URL(u).hostname==='www.ebi.ac.uk'?Response.json({resultList:{result:[{doi:'10.1234/server',id:'123',source:'MED',pubTypeList:{pubType:['Review']},abstractText:'verified abstract'}]}}):Response.json({esearchresult:{idlist:[]}})});
 try{const data=await f.read();stageCandidates(data.state,[{DOI:'10.1234/server',title:['Source paper']}],data.state.subscriptions[0],new Date().toISOString());await f.db.prepare('UPDATE workspaces SET payload=?').bind(JSON.stringify(data.state)).run();const id=data.state.discovery.candidates[0].id;
 assert.equal((await f.call('/api/discovery/enrich',{revision:9,candidateIds:[id]})).status,409);assert.equal(calls.length,0);
 const r=await f.call('/api/discovery/enrich',{revision:0,candidateIds:[id],doi:'10.1234/forged',url:'http://localhost'});assert.equal(r.status,200);const saved=await r.json();assert.equal(saved.state.items.length,0);assert.equal(saved.state.discovery.candidates[0].abstract,'verified abstract');assert.ok(calls.every(u=>!u.includes('forged')&&!u.includes('localhost')));
 assert.equal((await f.call('/api/discovery/confirm-type',{revision:0,candidateIds:[id],type:'review',confirmed:true})).status,409);
 const confirmed=await f.call('/api/discovery/confirm-type',{revision:1,candidateIds:[id],type:'review',confirmed:true});assert.equal(confirmed.status,200);assert.equal((await confirmed.json()).state.discovery.candidates[0].typeConfirmation.source,'user');
 }finally{await f.close()}
});

test('relevance ordering survives database read and ordinary state save before continuation',async()=>{
 const urls=[];let calls=0;
 const f=await fixture(async url=>{urls.push(new URL(url));if(calls++===0)return page(0);if(calls===2)throw Error('offline');return page(100,1)});
 try{
  assert.equal((await f.call('/api/search',{subscriptionId:'sub'})).status,200);
  let d=await f.read();
  assert.equal(d.state.subscriptions[0].searchProgress.ranking,'relevance');
  assert.equal(validate(d.state).subscriptions[0].searchProgress.ranking,'relevance');
  d.state.subscriptions[0].name='Renamed saved search';
  assert.equal((await f.call('/api/state',d,'PUT')).status,200);
  await f.unthrottle();
  assert.equal((await f.call('/api/search',{subscriptionId:'sub'})).status,200);
  d=await f.read();
  assert.equal(d.state.subscriptions[0].searchProgress.complete,true);
  assert.equal(d.state.subscriptions[0].searchProgress.ranking,'relevance');
  assert.ok(urls.every(u=>u.searchParams.get('sort')==='score'&&u.searchParams.get('order')==='desc'));
  assert.equal(urls.at(-1).searchParams.get('cursor'),'cursor-0');
 }finally{await f.close()}
});
