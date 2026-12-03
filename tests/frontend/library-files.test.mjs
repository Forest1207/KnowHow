import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLibraryFileActions} from '../../ui/features/library/file-actions.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function fixture(){
  const calls=[],messages=[],locks=[],item={id:'item',title:'Paper',deletedAt:'today',attachments:[{id:'file'}]};
  const runtime={workspace:{data:{items:[item]},revision:2,busy:false},session:{user:{id:'owner'},epoch:1,expired:false},route:{selected:'item'},selectedAttachment:'file',
    pendingAttachmentCleanup:0,libraryDrafts:new Map([['item','draft']]),libraryUndoStack:['undo'],
    promptDialog:async options=>{calls.push(['confirm',options]);return 'confirmed'},
    lock:value=>{runtime.workspace.busy=value;locks.push(value)},notify:message=>messages.push(message),render:()=>calls.push(['render']),
    api:async(path,request)=>{calls.push([path,JSON.parse(request.body)]);return {state:{items:[]},revision:3,complete:true}},verifyLibraryMutation:async result=>result};
  return {runtime,calls,messages,locks,item,actions:createLibraryFileActions(runtime)};
}
await test('purge confirms exact unique targets and removes drafts only after verification',async()=>{
  const f=fixture();assert.equal(await f.actions.purgeLibraryItems(['item','item']),true);
  assert.equal(f.calls[0][1].destructive,true);assert.deepEqual(f.calls[1],['/api/trash/purge',{itemIds:['item'],confirmed:true,revision:2}]);
  assert.equal(f.runtime.libraryDrafts.size,0);assert.equal(f.runtime.workspace.revision,3);assert.deepEqual(f.locks,[true,false]);
});
await test('cancel leaves workspace, undo history and network untouched',async()=>{
  const f=fixture();f.runtime.promptDialog=async()=>null;assert.equal(await f.actions.deleteLibraryAttachment(f.item,{id:'file'}),false);
  assert.equal(f.calls.length,0);assert.deepEqual(f.runtime.libraryUndoStack,['undo']);assert.deepEqual(f.locks,[]);
});
await test('confirmation rejects changed revisions, account epochs, data replacements and another write lock',async()=>{
  for(const change of [r=>r.workspace.revision++,r=>r.session.epoch++,r=>r.workspace.data={items:[]},r=>r.workspace.busy=true]){
    const f=fixture(),wait=deferred();f.runtime.promptDialog=()=>wait.promise;
    const result=f.actions.deleteLibraryAttachment(f.item,{id:'file'});assert.equal(f.runtime.workspace.busy,false);
    change(f.runtime);wait.resolve('confirmed');assert.equal(await result,false);assert.equal(f.calls.length,0);assert.deepEqual(f.runtime.libraryUndoStack,['undo']);
  }
});
await test('verified responses from an old session cannot overwrite state or unlock another task',async()=>{
  const f=fixture(),wait=deferred();f.runtime.verifyLibraryMutation=()=>wait.promise;
  const result=f.actions.moveLibraryAttachment('file','item','next');await Promise.resolve();
  f.runtime.session.epoch++;const state={items:[{id:'new-owner'}]};f.runtime.workspace.data=state;
  wait.resolve({state:{items:[]},revision:9});assert.equal(await result,false);assert.equal(f.runtime.workspace.data,state);assert.deepEqual(f.locks,[true]);assert.equal(f.messages.length,0);
});
await test('mutation does not replace a newer workspace revision',async()=>{
  const f=fixture(),wait=deferred();f.runtime.verifyLibraryMutation=()=>wait.promise;
  const result=f.actions.moveLibraryAttachment('file','item','next');await Promise.resolve();f.runtime.workspace.revision=8;
  wait.resolve({state:{items:[]},revision:3});assert.equal(await result,false);assert.equal(f.runtime.workspace.revision,8);assert.equal(f.runtime.workspace.data.items[0],f.item);assert.deepEqual(f.locks,[true,false]);
});
await test('partial cleanup remains retryable without another item deletion confirmation',async()=>{
  const f=fixture();f.runtime.api=async(path,request)=>{f.calls.push([path,JSON.parse(request.body)]);return {state:{items:[]},revision:3,cleanupPending:2}};
  assert.equal(await f.actions.purgeLibraryItems(['item']),false);assert.equal(f.runtime.pendingAttachmentCleanup,2);
  f.runtime.api=async(path,request)=>{f.calls.push([path,JSON.parse(request.body)]);return {state:{items:[]},revision:4,complete:true}};
  assert.equal(await f.actions.purgeLibraryItems([]),true);assert.equal(f.calls.filter(([kind])=>kind==='confirm').length,1);assert.equal(f.runtime.pendingAttachmentCleanup,0);
});
await test('late failure from prior session is silent',async()=>{
  const f=fixture(),wait=deferred();f.runtime.api=()=>wait.promise;
  const result=f.actions.moveLibraryAttachment('file','item','next');f.runtime.session.epoch++;wait.reject(Error('old failure'));
  assert.equal(await result,false);assert.equal(f.messages.length,0);assert.deepEqual(f.locks,[true]);
});
await test('attachment deletion keeps server revision payload and clears selected attachment on success',async()=>{
  const f=fixture();assert.equal(await f.actions.deleteLibraryAttachment(f.item,{id:'file',name:'Source.pdf'}),true);
  assert.deepEqual(f.calls[1],['/api/attachments/delete',{attachmentId:'file',itemId:'item',revision:2}]);assert.equal(f.runtime.selectedAttachment,null);assert.deepEqual(f.runtime.libraryUndoStack,[]);
});
