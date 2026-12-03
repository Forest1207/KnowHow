import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import {evidenceSearchTerms} from '../../ui/core/search.mjs';
import {createAttachmentController} from '../../ui/features/library/attachments.js';
const window=new Window();globalThis.document=window.document;
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(){
 document.body.innerHTML='';const file={id:'pdf',name:'Paper.pdf'},item={id:'item',title:'Original',attachments:[file]},calls=[],notices=[],locks=[];let navigation='library:item';
 const result={hints:{query:'paper'},candidates:[{title:'Identified',doi:'10/example',type:'journal-article'}]};
 const host={...dom,evidenceSearchTerms,hitEl:(tag,cls,text)=>dom.el(tag,cls,text),clone:structuredClone,
 workspace:{data:{items:[item]},revision:1,busy:false},session:{user:{id:'user'},epoch:1,expired:false},route:{selected:'item'},libraryDrafts:new Map(),libraryNavigationKey:()=>navigation,
 lock:v=>{host.workspace.busy=v;locks.push(v)},notify:message=>notices.push(message),render:()=>calls.push(['render']),
 api:async(path,request)=>{calls.push([path,request]);return path.endsWith('/identify')?result:{state:host.workspace.data,revision:2,attachment:file}},verifyLibraryMutation:async value=>value,
 mutate:async next=>{calls.push(['mutate',next]);host.workspace.data=next;host.workspace.revision++;return true}};
 return {host,item,file,result,calls,notices,locks,controller:createAttachmentController(host),navigate:value=>{navigation=value}};
}
await test('upload retains binary headers, installs verified state and identifies the attached PDF',async()=>{
 const f=fixture(),file=new window.File(['pdf'],'A paper.pdf',{type:'application/pdf'});assert.equal(await f.controller.uploadAttachment('item',file),true);
 const request=f.calls[0][1];assert.equal(request.body,file);assert.equal(request.headers['X-Filename'],'A%20paper.pdf');assert.equal(request.headers['Content-Type'],'application/pdf');assert.equal(f.host.workspace.revision,2);assert.ok(document.querySelector('#identifyDialog')?.open);assert.equal(f.calls.some(([path])=>path==='/api/attachments/pdf/identify'),true);f.controller.closeIdentifyDialog();
});
await test('old upload response cannot update another session or release its lock',async()=>{
 const f=fixture(),wait=deferred(),state=f.host.workspace.data;f.host.api=()=>wait.promise;const pending=f.controller.uploadAttachment('item',{name:'file.txt',type:'text/plain'});f.host.session.epoch++;wait.resolve({state:{items:[]},revision:7});assert.equal(await pending,false);assert.equal(f.host.workspace.data,state);assert.deepEqual(f.locks,[true]);assert.deepEqual(f.notices,[]);
});
await test('navigation during upload keeps uploaded state without opening a delayed identification dialog',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;const pending=f.controller.uploadAttachment('item',{name:'file.pdf'});f.navigate('notes');wait.resolve({state:f.host.workspace.data,revision:2,attachment:f.file});assert.equal(await pending,true);assert.equal(f.host.workspace.revision,2);assert.equal(document.querySelector('dialog'),null);
});
await test('identification rejects stale navigation, revision and removed attachments',async()=>{
 for(const change of [f=>f.navigate('other'),f=>f.host.workspace.revision++,f=>f.host.workspace.data.items[0].attachments=[]]){
  const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;const pending=f.controller.identifyAttachment(f.item,f.file);change(f);wait.resolve(f.result);assert.equal(await pending,false);assert.equal(document.querySelector('dialog'),null);
 }
});
await test('metadata failure preserves candidate window; success applies normalized bibliographic fields',async()=>{
 const f=fixture();f.controller.openIdentifyDialog(f.item,f.file,f.result);f.host.mutate=async()=>false;assert.equal(await f.controller.applyIdentifiedMetadata(f.item,f.result.candidates[0]),false);assert.equal(document.querySelector('dialog').open,true);
 let applied;f.host.mutate=async next=>{applied=next;return true};assert.equal(await f.controller.applyIdentifiedMetadata(f.item,f.result.candidates[0]),true);assert.equal(document.querySelector('dialog'),null);assert.equal(applied.items[0].type,'期刊文章');assert.equal(applied.items[0].url,'https://doi.org/10/example');
});
await test('candidate confirmation rejects modified workspace or dirty local draft',async()=>{
 for(const change of [f=>f.host.workspace.revision++,f=>f.host.libraryDrafts.set('item',{dirty:true}),f=>f.host.session.epoch++]){
  const f=fixture();f.controller.openIdentifyDialog(f.item,f.file,f.result);change(f);assert.equal(await f.controller.applyIdentifiedMetadata(f.item,f.result.candidates[0]),false);assert.equal(f.calls.some(([kind])=>kind==='mutate'),false);f.controller.closeIdentifyDialog();
 }
});
await test('late metadata success cannot close a newer candidate window',async()=>{
 const f=fixture(),wait=deferred();f.controller.openIdentifyDialog(f.item,f.file,f.result);f.host.mutate=()=>wait.promise;const pending=f.controller.applyIdentifiedMetadata(f.item,f.result.candidates[0]);f.controller.openIdentifyDialog(f.item,f.file,f.result);const latest=document.querySelector('dialog');wait.resolve(true);await pending;assert.equal(document.querySelector('dialog'),latest);assert.equal(latest.open,true);f.controller.closeIdentifyDialog();
});
await test('upload verification cannot regress state received during verification',async()=>{
 const f=fixture(),wait=deferred();f.host.verifyLibraryMutation=()=>wait.promise;const pending=f.controller.uploadAttachment('item',{name:'file.txt'});await tick();f.host.workspace.revision=8;const state=f.host.workspace.data;wait.resolve({state:{items:[]},revision:2});assert.equal(await pending,false);assert.equal(f.host.workspace.data,state);assert.equal(f.host.workspace.revision,8);
});
window.happyDOM.abort();
