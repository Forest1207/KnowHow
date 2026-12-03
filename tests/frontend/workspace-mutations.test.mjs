import {test} from 'node:test';import assert from 'node:assert/strict';
import {createWorkspaceMutations} from '../../ui/core/workspace-mutations.js';
import * as geometry from '../../lib/canvas-geometry.mjs';
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
function fixture(){
 const state={items:[{id:'paper',title:'Before'}],topics:[{id:'topic',canvasX:0,canvasY:0}],edges:[],collections:[],subscriptions:[],runs:[],canvasGroups:[]},calls=[],notices=[];
 const host={workspace:{data:state,revision:1,busy:false},session:{user:{id:'u'},epoch:1},libraryUndoStack:[],libraryRedoStack:[],libraryUndoBusy:false,canvasCleanupTopicChanges:(old,next)=>next,canvasShapeModel:null,canvasShapesSupported:()=>true,canvasGeometryFlight:null,canvasGeometryModel:geometry,canvasImportSame:(a,b)=>JSON.stringify(a)===JSON.stringify(b),canvasGeometryCurrent:()=>false,canvasGeometryError:'',canvasGeometryStatus:()=>({pending:false}),canvasHistoryRestoreGroupIndexes:()=>['group'],canvasRuntime:{refreshHistory:()=>{}},clone:structuredClone,libraryNavigationKey:()=> 'here',lock:value=>{host.workspace.busy=value;calls.push(['lock',value])},notify:message=>notices.push(message),render:()=>calls.push(['render']),verifyLibraryMutation:async result=>result};
 host.api=async(path,options)=>{const body=JSON.parse(options.body);calls.push(['api',body]);return {state:body.state,revision:body.revision+1}};
 return {host,calls,notices,controller:createWorkspaceMutations(host),next:()=>({...structuredClone(host.workspace.data),items:[{id:'paper',title:'After'}]})};
}
await test('workspace writes capture session history and preserve the revision payload',async()=>{
 const f=fixture();assert.equal(await f.controller.mutate(f.next()),true);assert.equal(f.host.workspace.revision,2);assert.equal(f.host.workspace.data.items[0].title,'After');assert.equal(f.calls.find(([kind])=>kind==='api')[1].revision,1);assert.equal(f.host.libraryUndoStack[0].epoch,1);assert.equal(f.host.libraryUndoStack[0].state.items[0].title,'Before');assert.equal(f.host.workspace.busy,false);
});
await test('duplicate writes are rejected while the first request is pending',async()=>{
 const f=fixture(),wait=deferred();let count=0;f.host.api=()=>{count++;return wait.promise};const first=f.controller.mutate(f.next());assert.equal(await f.controller.mutate(f.next()),false);wait.resolve({state:f.next(),revision:2});assert.equal(await first,true);assert.equal(count,1);
});
await test('same-account session changes suppress old writes, history changes and unlocks',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;const task=f.controller.mutate(f.next());f.host.session.epoch++;const history=[{newSession:true}];f.host.libraryUndoStack=history;wait.resolve({state:f.next(),revision:99});assert.equal(await task,false);assert.equal(f.host.workspace.revision,1);assert.equal(f.host.libraryUndoStack,history);assert.equal(f.host.workspace.busy,true);assert.deepEqual(f.notices,[]);
});
await test('failed old requests do not clear newer session history or show errors',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;const task=f.controller.mutate(f.next());f.host.session.epoch++;const history=[{newSession:true}];f.host.libraryUndoStack=history;wait.reject(Error('offline'));assert.equal(await task,false);assert.equal(f.host.libraryUndoStack,history);assert.deepEqual(f.notices,[]);assert.equal(f.host.workspace.busy,true);
});
await test('verification cannot roll back a newer workspace revision',async()=>{
 const f=fixture();f.host.verifyLibraryMutation=async result=>{f.host.workspace.revision=7;return result};assert.equal(await f.controller.mutate(f.next()),false);assert.equal(f.host.workspace.revision,7);assert.equal(f.host.workspace.data.items[0].title,'Before');assert.equal(f.host.workspace.busy,false);
});
await test('pending geometry is merged without overwriting explicit foreground edits',async()=>{
 for(const edited of [false,true]){const f=fixture(),wait=deferred();f.host.canvasGeometryFlight=wait.promise;const next=f.next();if(edited)next.topics[0].canvasX=40;const task=f.controller.mutate(next);f.host.workspace.data=structuredClone(f.host.workspace.data);f.host.workspace.data.topics[0].canvasX=20;f.host.workspace.revision=2;wait.resolve();assert.equal(await task,true);assert.equal(f.host.workspace.data.topics[0].canvasX,edited?40:20);assert.equal(f.calls.find(([kind])=>kind==='api')[1].revision,2);assert.deepEqual(f.calls.filter(([kind])=>kind==='lock'),[['lock',true],['lock',false]])}
});
await test('unrelated changes during geometry wait abort without sending the mutation',async()=>{
 const f=fixture(),wait=deferred();f.host.canvasGeometryFlight=wait.promise;const task=f.controller.mutate(f.next());f.host.workspace.data=structuredClone(f.host.workspace.data);f.host.workspace.data.items[0].title='Remote edit';f.host.workspace.revision=2;wait.resolve();assert.equal(await task,false);assert.ok(!f.calls.some(([kind])=>kind==='api'));assert.match(f.notices[0],/变化/);assert.equal(f.host.workspace.busy,false);
});
await test('navigation changes preserve saved state without forcing the old view to render',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;const task=f.controller.mutate(f.next());f.host.libraryNavigationKey=()=> 'elsewhere';wait.resolve({state:f.next(),revision:2});assert.equal(await task,true);assert.ok(!f.calls.some(([kind])=>kind==='render'));assert.equal(f.host.workspace.revision,2);
});
await test('undo and redo rebind revisions and preserve restore indexes',async()=>{
 const f=fixture();await f.controller.mutate(f.next());assert.equal(await f.controller.undoLibraryChange(),true);assert.equal(f.host.workspace.data.items[0].title,'Before');assert.deepEqual(f.calls.filter(([kind])=>kind==='api')[1][1].restoreCanvasGroupIndexes,['group']);assert.equal(f.host.libraryRedoStack[0].afterRevision,3);assert.equal(await f.controller.redoLibraryChange(),true);assert.equal(f.host.workspace.data.items[0].title,'After');assert.equal(f.host.libraryUndoStack[0].afterRevision,4);assert.equal(f.host.libraryUndoBusy,false);
});
await test('history from an earlier session is rejected without writing',async()=>{
 const f=fixture();await f.controller.mutate(f.next());const count=f.calls.filter(([kind])=>kind==='api').length;f.host.session.epoch++;assert.equal(await f.controller.undoLibraryChange(),false);assert.equal(f.host.libraryUndoStack.length,0);assert.equal(f.calls.filter(([kind])=>kind==='api').length,count);
});
