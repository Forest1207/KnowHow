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
await test('canvas exports directly and ignores a disposed board',async()=>{
 const f=fixture(),downloads=[];f.runtime.host.confirm=()=>assert.fail('unexpected confirmation');
 f.runtime.api={current:{getSceneElements:()=>[{id:'note',type:'text',x:1,y:2,width:200,height:100,text:'研究笔记'}]}};
 f.runtime.initial={title:'研究白板'};f.runtime.download=(name,blob)=>downloads.push({name,blob});
 const transfer=createTransferController(f.runtime);await transfer.exportCanvas();
 assert.equal(downloads.length,1);assert.equal(downloads[0].name,'研究白板.canvas');
 const data=JSON.parse(await downloads[0].blob.text());assert.equal(data.nodes[0].text,'研究笔记');assert.deepEqual(data.edges,[]);
 f.ctx.active=false;await transfer.exportCanvas();assert.equal(downloads.length,1);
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
