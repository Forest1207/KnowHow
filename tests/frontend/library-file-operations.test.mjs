import {test} from 'node:test';import assert from 'node:assert/strict';
import {createLibraryFileOperations} from '../../ui/features/library/file-operations.js';
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve}};
function fixture(){
 const calls=[],item={id:'a',attachments:[]};let handler,picker,editor=1;
 const host={session:{user:{id:'u'},epoch:1},workspace:{data:{items:[item],collections:[{id:'folder'}]},revision:1,busy:false},route:{view:'library',selected:'a',collection:'folder'},TRASH:':trash',libraryDrafts:new Map(),filedIn:()=>['folder'],clone:structuredClone,uid:()=> 'new',libraryNavigationKey:()=> 'original',lock:value=>{host.workspace.busy=value;calls.push(['lock',value])},notify:message=>calls.push(['notify',message]),render:()=>calls.push(['render']),previewAttachment:file=>calls.push(['preview',file]),
  openLibraryEditor:(title,fn)=>{handler=fn},editorGuard:()=>{const snapshot=editor;return ()=>editor===snapshot},$:()=>({close:()=>calls.push(['close'])}),field:()=>({}),openMacFilePicker:(item,options)=>{picker=options},saveLibraryDraft:async()=>true,uploadAttachment:async(...args)=>{calls.push(['upload',...args]);return true},verifyLibraryMutation:async result=>result,
  api:async(path,options)=>{calls.push(['api',path]);return {state:host.workspace.data,revision:2}},mutate:async(state,message,options)=>{calls.push(['mutate',options]);host.workspace.data=state;return true}};
 return {host,calls,item,controller:createLibraryFileOperations(host),submit:(url='https://example.org',title='')=>handler(new Map([['url',url],['title',title]])),picker:()=>picker,replaceEditor:()=>editor++};
}
await test('attachment link validates URL before writing and saves verified state',async()=>{
 const f=fixture();f.controller.libraryLinkEditor(true);await assert.rejects(f.submit('javascript:alert(1)'),/HTTP/);await assert.rejects(f.submit('https://user:secret@example.org'),/凭证/);assert.equal(f.calls.length,0);assert.equal(await f.submit(),true);assert.equal(f.host.workspace.revision,2);assert.equal(f.calls.filter(([kind])=>kind==='close').length,1);assert.equal(f.host.workspace.busy,false);
});
await test('link completion cannot close a replacement editor or steal changed navigation',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;f.controller.libraryLinkEditor(true);const task=f.submit();f.replaceEditor();f.host.libraryNavigationKey=()=> 'elsewhere';wait.resolve({state:f.host.workspace.data,revision:2});await task;assert.equal(f.host.workspace.revision,2);assert.ok(!f.calls.some(([kind])=>kind==='render'||kind==='close'));
});
await test('old-session link responses cannot adopt state or release a newer lock',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;f.controller.libraryLinkEditor(true);const task=f.submit();f.host.session.epoch++;wait.resolve({state:{items:[],collections:[]},revision:9});assert.equal(await task,false);assert.equal(f.host.workspace.revision,1);assert.equal(f.host.workspace.busy,true);
});
await test('removed attachment targets and regressed verification results are rejected',async()=>{
 const f=fixture();f.controller.libraryLinkEditor(true);f.item.deletedAt='today';await assert.rejects(f.submit(),/移除/);assert.equal(f.calls.length,0);delete f.item.deletedAt;f.host.verifyLibraryMutation=async result=>{f.host.workspace.revision=5;return result};await assert.rejects(f.submit(),/更新/);assert.equal(f.host.workspace.revision,5);assert.equal(f.host.workspace.busy,false);
});
await test('new links retain their chosen collection and do not select after navigation changes',async()=>{
 const f=fixture(),wait=deferred();f.controller.libraryLinkEditor(false);let saved;f.host.mutate=async(state,message,options)=>{saved=state;assert.equal(options.renderResult,false);return wait.promise};const task=f.submit('https://example.org','Title');f.host.libraryNavigationKey=()=> 'elsewhere';wait.resolve(true);await task;assert.deepEqual(saved.items[0].collectionIds,['folder']);assert.equal(saved.items[0].title,'Title');assert.equal(f.host.route.selected,'a');assert.ok(!f.calls.some(([kind])=>kind==='render'));assert.ok(f.calls.some(([kind])=>kind==='close'));
});
await test('file picker rechecks target and session after saving a dirty draft',async()=>{
 const f=fixture(),wait=deferred();f.host.libraryDrafts.set('a',{dirty:true});f.host.saveLibraryDraft=()=>wait.promise;f.controller.pickFile(false);const task=f.picker().onSubmit({name:'file.pdf'},()=>true);f.item.deletedAt='today';wait.resolve(true);assert.equal(await task,false);assert.ok(!f.calls.some(([kind])=>kind==='upload'));delete f.item.deletedAt;f.controller.pickFile(false);f.host.session.epoch++;assert.equal(await f.picker().onSubmit({name:'file.pdf'},()=>true),false);
});
