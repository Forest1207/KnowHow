import {pendingTrashCleanup} from './lib/trash-purge.mjs';
import {isolatedWorkspaceGate} from './test-support/legacy-api-gate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {Miniflare} from 'miniflare';
import {emptyState,validate} from './lib/pkm.mjs';
import {discoveryState} from './lib/discovery.mjs';

function stateWithEdge(extra={}) {
 const state=emptyState();
 state.topics=[{id:'a',title:'Heparanase',level:0},{id:'b',title:'Extracellular matrix',level:1}];
 state.edges=[{id:'edge',from:'a',to:'b',relation:'补充',...extra}];
 return state;
}
test('edge context is optional and preserves legacy schema and relation categories',()=>{
 const state=stateWithEdge();
 assert.deepEqual(validate(state),state);
 assert.equal(validate(state).schemaVersion,2);
 for(const relation of ['补充','挑战','迁移','前置'])assert.equal(validate(stateWithEdge({relation})).edges[0].relation,relation);
});
test('edge label and rationale round trip verbatim without mutating input',()=>{
 const state=stateWithEdge({label:'降解基质中的硫酸乙酰肝素',note:'假设：酶活性改变基质结构。\n需核查原文实验条件。'});
 const before=structuredClone(state),saved=validate(state);
 assert.deepEqual(saved,state);assert.deepEqual(state,before);
 saved.edges[0].note='edited';assert.deepEqual(state,before);
 assert.equal(validate(stateWithEdge({label:'字'.repeat(80),note:'字'.repeat(4000)})).edges[0].note.length,4000);
 assert.equal(validate(stateWithEdge({label:'',note:''})).edges[0].label,'');
});
test('edge context rejects oversized and non-string fields',()=>{
 for(const [field,limit] of [['label',80],['note',4000]]){
  for(const value of ['x'.repeat(limit+1),null,42,false,[],{}]){
   assert.throws(()=>validate(stateWithEdge({[field]:value})),e=>e.status===400&&e.message.includes(field));
  }
 }
});
test('semantic labels cannot replace relation validation or valid topic references',()=>{
 for(const extra of [{relation:'促进'},{from:'missing'},{to:'a'}])assert.throws(()=>validate(stateWithEdge({label:'促进',note:'说明',...extra})),e=>e.status===400);
});

// Exercise the real state routes against local D1 with a fixed test identity;
// authentication behavior is covered by the dedicated authentication suite.
async function fixture(){
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("test")}}',d1Databases:['DB']});
 const db=await mf.getD1Database('DB');
 await db.prepare('CREATE TABLE workspaces(owner TEXT PRIMARY KEY,payload TEXT,revision INTEGER,updated_at TEXT)').run();
 await db.prepare('CREATE TABLE attachments(owner TEXT,item_id TEXT)').run();
 let src=await readFile('lib/api.ts','utf8');
 src=isolatedWorkspaceGate+src.replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
 const handle=new Function('pendingTrashCleanup','env','emptyState','validate','discoveryState','authRoutes','resolveMember','strictOrigin','secureStorage',stripTypeScriptTypes(src)+'\nreturn handle;')(pendingTrashCleanup,{DB:db,BUCKET:{}},emptyState,validate,discoveryState,async()=>null,async()=>({id:'edge-test-owner'}),()=>{},()=>false);
 const call=(method,payload)=>handle(new Request('https://example.test/api/state',{method,headers:{'content-type':'application/json',origin:'https://example.test'},...(method==='GET'?{}:{body:JSON.stringify(payload)})}));
 return {call,close:()=>mf.dispose()};
}
test('API persists, edits, clears and reloads edge context; rejected writes preserve prior content',async()=>{
 const f=await fixture();
 try{
  const state=stateWithEdge({label:'作用于',note:'有待原文核验的机制关联'});
  let r=await f.call('PUT',{state,revision:0});assert.equal(r.status,200);
  let d=await (await f.call('GET')).json();assert.deepEqual(d.state.edges,state.edges);assert.equal(d.state.schemaVersion,2);
  const revision=d.revision;
  for(const patch of [{label:'x'.repeat(81)},{note:'x'.repeat(4001)},{label:23},{note:{text:'bad'}}]){
   const invalid=structuredClone(d);Object.assign(invalid.state.edges[0],patch);
   assert.equal((await f.call('PUT',invalid)).status,400);
   const unchanged=await (await f.call('GET')).json();assert.deepEqual(unchanged.state.edges,state.edges);assert.equal(unchanged.revision,revision);
  }
  d.state.edges[0].label='重新解释';d.state.edges[0].note='更新后的关系说明';
  r=await f.call('PUT',d);assert.equal(r.status,200);
  let saved=await (await f.call('GET')).json();assert.equal(saved.state.edges[0].label,'重新解释');assert.equal(saved.state.edges[0].note,'更新后的关系说明');
  assert.equal((await f.call('PUT',d)).status,409);
  delete saved.state.edges[0].label;delete saved.state.edges[0].note;
  assert.equal((await f.call('PUT',saved)).status,200);
  saved=await (await f.call('GET')).json();assert.deepEqual(saved.state.edges,stateWithEdge().edges);
 }finally{await f.close()}
});
