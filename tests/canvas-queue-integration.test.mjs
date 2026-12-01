import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as model from '../lib/canvas-geometry.mjs';

const src=readFileSync(new URL('../ui/app.js',import.meta.url),'utf8');
const geometry=src.slice(src.indexOf('let canvasGeometryQueue='),src.indexOf('function canvasChildren(parentId)'));
const mutation=src.slice(src.indexOf('async function mutate('),src.indexOf('async function init()'));
const makeState=()=>({items:[{id:'paper',title:'Original title'}],topics:[{id:'a',parentId:'file',canvasX:0,canvasY:25}],edges:[],collections:[],subscriptions:[],runs:[],canvasGroups:[]});
const noOp=()=>{};
function fixture(){
 let timerId=0, timers=new Map(), locks=[], notices=[], requests=[], remote=makeState(), serverRevision=1;
 const context=vm.createContext({state:structuredClone(remote),revision:1,sessionUser:{id:'owner'},sessionEpoch:0,sessionExpired:false,canvasGeometryModel:model,canvasGeometryCapability:{owner:'owner',epoch:0,supported:true},canvasRuntime:{refreshGeometrySnapshot:noOp,refreshHistory:noOp},busy:false,libraryUndoStack:[],libraryRedoStack:[],libraryUndoBusy:false,canvasShapeModel:null,workspaceResponseCanAdvance:r=>r?.state&&r.revision>=context.revision,verifyLibraryMutation:async response=>response,canvasCleanupTopicChanges:(_prior,next)=>next,canvasImportSame:(a,b)=>JSON.stringify(a)===JSON.stringify(b),clone:structuredClone,AbortSignal,confirm:()=>true,lock:v=>{context.busy=v;locks.push(v)},notify:(message,error)=>notices.push({message,error}),render:noOp,setTimeout:(run,delay)=>{timers.set(++timerId,{run,delay});return timerId},clearTimeout:id=>timers.delete(id)});
 context.api=(path,options)=>{
  const body=options.body?JSON.parse(options.body):null;
  if(path==='/api/canvas/geometry')return new Promise((resolve,reject)=>requests.push({edits:body.edits,ack({timeout=false}={}){try{const previousRevision=serverRevision;const p=model.applyGeometry(remote,body.edits);remote=structuredClone(p.state);if(p.changed)serverRevision++;if(timeout)reject(Error('network timeout'));else resolve({state:structuredClone(remote),revision:serverRevision,previousRevision,changed:p.changed})}catch(error){reject(error)}},reject}));
  if(path==='/api/state'&&options.method==='PUT'){
   assert.equal(context.busy,true);
   if(body.revision!==serverRevision)throw Object.assign(Error('revision conflict'),{status:409});
   remote=body.state;serverRevision++;
   return Promise.resolve({state:structuredClone(remote),revision:serverRevision});
  }
  if(path==='/api/state')return Promise.resolve({state:structuredClone(remote),revision:serverRevision});
  throw Error('Unexpected request '+path);
 };
 vm.runInContext(geometry+mutation,context);
 const move=x=>vm.runInContext(`stageCanvasGeometry((()=>{const next=clone(canvasGeometryView(state));next.topics[0].canvasX=${x};return next;})())`,context);
 const x=()=>vm.runInContext('canvasGeometryView(state).topics[0].canvasX',context);
 return {context,remote:()=>remote,remoteTitle:value=>{remote.items[0].title=value;serverRevision++},requests,locks,notices,move,x,flush:()=>vm.runInContext('flushCanvasGeometry()',context),timers,flushScheduled:()=>{const timer=[...timers.entries()].at(-1);assert.ok(timer,'a background retry is scheduled');timers.delete(timer[0]);timer[1].run();return vm.runInContext('canvasGeometryFlight',context);},remoteGeometry:changes=>{Object.assign(remote.topics[0],changes);serverRevision++},foreground:(title)=>vm.runInContext(`mutate({...state,items:[{id:'paper',title:${JSON.stringify(title)}}]})`,context)};
}
test('background drag accepts another drag without touching global controls',async()=>{
 const f=fixture();f.move(60);const first=f.flush();
 assert.equal(f.context.busy,false);assert.deepEqual(f.locks,[]);
 f.move(100);assert.equal(f.x(),100);assert.equal(f.context.state.topics[0].canvasX,0);
 f.requests[0].ack();await first;assert.equal(f.x(),100);
 const second=f.flush();f.requests[1].ack();await second;
 assert.equal(f.remote().topics[0].canvasX,100);assert.deepEqual(f.locks,[]);
});
test('explicit metadata edit waits only for active drag write and preserves both changes',async()=>{
 const f=fixture();f.move(60);const first=f.flush();f.move(95);
 const metadata=f.foreground('User edited title');
 f.requests[0].ack();await first;assert.equal(await metadata,true);
 assert.equal(f.remote().topics[0].canvasX,60);assert.equal(f.remote().items[0].title,'User edited title');
 const second=f.flush();f.requests[1].ack();await second;
 assert.equal(f.remote().topics[0].canvasX,95);assert.equal(f.remote().items[0].title,'User edited title');
});
test('explicit edit based on stale data refuses to overwrite remote content after a gesture',async()=>{
 const f=fixture();f.move(60);const first=f.flush();const metadata=f.foreground('Stale local title');
 f.remoteTitle('New in other tab');f.requests[0].ack();await first;
 assert.equal(await metadata,false);assert.equal(f.remote().items[0].title,'New in other tab');
 assert.equal(f.remote().topics[0].canvasX,60);assert.ok(f.notices.some(n=>n.error));
});
test('timed-out accepted batch is replayed exactly before a later move',async()=>{
 const f=fixture();f.move(60);const first=f.flush();f.move(95);
 f.requests[0].ack({timeout:true});await first;assert.equal(f.x(),95);
 const replay=f.flushScheduled();assert.equal(f.requests[1].edits[0].after.canvasX,60);
 f.requests[1].ack();await replay;assert.equal(f.x(),95);
 const next=f.flush();assert.equal(f.requests[2].edits[0].before.canvasX,60);f.requests[2].ack();await next;
 assert.equal(f.remote().topics[0].canvasX,95);assert.deepEqual(f.locks,[]);
});

test('a stale drag silently rebases the newest local move, without overwriting remote content or untouched geometry',async()=>{
 const f=fixture();
 f.move(60);const first=f.flush();f.move(95);
 f.remoteTitle('New title');f.remoteGeometry({canvasX:40,canvasY:80});
 f.requests[0].ack();await first;
 assert.equal(f.context.busy,false);assert.equal(f.x(),95);assert.deepEqual(f.notices,[]);
 assert.ok([...f.timers.values()].some(timer=>timer.delay===500));
 const retry=f.flushScheduled();
 assert.deepEqual(f.requests[1].edits,[{table:'topics',id:'a',parentId:'file',before:{canvasX:40},after:{canvasX:95}}]);
 f.requests[1].ack();await retry;
 assert.equal(f.remote().topics[0].canvasX,95);assert.equal(f.remote().topics[0].canvasY,80);
 assert.equal(f.remote().items[0].title,'New title');assert.deepEqual(f.locks,[]);
 assert.equal(vm.runInContext('canvasGeometryStatus().pending',f.context),false);
});
test('a node moved to another board remotely does not get repositioned or block subsequent saves',async()=>{
 const f=fixture();f.move(60);const first=f.flush();
 f.remoteGeometry({parentId:'other',canvasX:40});f.requests[0].ack();await first;
 assert.equal(f.x(),40);assert.equal(f.remote().topics[0].parentId,'other');
 assert.equal(vm.runInContext('canvasGeometryStatus().pending',f.context),false);
 assert.deepEqual(f.notices,[]);assert.equal(f.timers.size,0);
});
