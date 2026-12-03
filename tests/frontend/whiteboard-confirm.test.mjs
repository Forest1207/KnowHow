import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLeaveController} from '../../ui/whiteboard/leave-controller.js';
import {createTransferController} from '../../ui/whiteboard/transfer-controller.js';
import {createSidebarController} from '../../ui/whiteboard/sidebar-controller.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function fixture(){
 const calls=[],ctx={active:true,role:'owner',elements:[],files:{},appState:{viewBackgroundColor:'#fff'},pending:null,revision:1};
 const runtime={ctx,host:{confirm:async()=>true},hasDirty:()=>true,persist:async()=>{calls.push('persist');return true},back:()=>calls.push('back'),setError:message=>calls.push(message)};
 return {ctx,runtime,calls,leave:createLeaveController(runtime).leave};
}
await test('return waits for successful draft persistence and rejects duplicate clicks',async()=>{
 const f=fixture(),wait=deferred();f.runtime.persist=()=>wait.promise;const pending=f.leave();await Promise.resolve();assert.deepEqual(f.calls,[]);await f.leave();wait.resolve(true);await pending;assert.deepEqual(f.calls,['back']);
});
await test('cancel and failed persistence never leave the board',async()=>{
 const f=fixture();f.runtime.host.confirm=async()=>false;await f.leave();assert.deepEqual(f.calls,[]);
 f.runtime.host.confirm=async()=>true;f.runtime.persist=async()=>false;await f.leave();assert.deepEqual(f.calls,[]);assert.equal(f.ctx.leaving,false);
});
await test('board disposal and changes during persistence prevent leaving with an older draft',async()=>{
 for(const change of [f=>f.ctx.active=false,f=>f.ctx.elements=[],f=>f.ctx.files={},f=>f.ctx.pending={requestId:'new'},f=>f.ctx.appState.viewBackgroundColor='#000']){
  const f=fixture(),wait=deferred();f.runtime.persist=()=>wait.promise;const pending=f.leave();await Promise.resolve();change(f);wait.resolve(true);await pending;assert.equal(f.calls.includes('back'),false);
 }
});
await test('clean board returns without confirmation or persistence',async()=>{
 const f=fixture();f.runtime.hasDirty=()=>false;f.runtime.host.confirm=()=>assert.fail('unexpected confirmation');await f.leave();assert.deepEqual(f.calls,['back']);
});
await test('canvas export does not download after disposal while confirming',async()=>{
 const f=fixture(),wait=deferred();f.runtime.host.confirm=()=>wait.promise;f.runtime.download=()=>assert.fail('stale download');
 const pending=createTransferController(f.runtime).exportCanvas();f.ctx.active=false;wait.resolve(true);await pending;
});
const OriginalFormData=globalThis.FormData;
globalThis.FormData=class {constructor(target){this.target=target}get(key){return this.target[key]}};
try {
await test('share confirmation rechecks dirty state, revision, owner role and sidebar context',async()=>{
 for(const change of [f=>f.runtime.hasDirty=()=>true,f=>f.ctx.revision++,f=>f.ctx.role='viewer',f=>f.ctx.sidebarRevision=1,f=>f.ctx.active=false]){
  const f=fixture(),wait=deferred();f.runtime.hasDirty=()=>false;f.runtime.host.confirm=()=>wait.promise;f.runtime.host.api=()=>assert.fail('stale share');
  const pending=createSidebarController(f.runtime).share({preventDefault(){},target:{email:'member@test',role:'viewer'}});change(f);wait.resolve(true);await pending;assert.equal(f.ctx.shareSaving,false);
 }
});
} finally {globalThis.FormData=OriginalFormData}
