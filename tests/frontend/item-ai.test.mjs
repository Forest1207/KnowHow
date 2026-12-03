import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import {createItemAIController} from '../../ui/features/library/item-ai.js';
const window=new Window();globalThis.document=window.document;
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const tick=()=>new Promise(r=>setImmediate(r));
function fixture(){
 document.body.innerHTML='<dialog id="aiUnsaved"><p id="aiUnsavedWarning"></p><textarea id="aiUnsavedResult"></textarea><p id="aiUnsavedMeta"></p></dialog>';
 const item={id:'paper',title:'Paper',attachments:[]},provider={id:'p',baseUrl:'https://provider.test',model:'model',active:true,hasKey:true};
 const prepared={requestProvider:provider,requestPreview:'code',requestTemplateHash:'request-hash',requestLimits:{maxTokens:100,model:'model',thinking:'disabled'},promptPreview:'prompt',templateHash:'template-hash',fixedRules:{system:'',schema:'',transport:'',dataScope:''},revision:1,inputFingerprint:'input-hash',metadata:Object.fromEntries(['title','authors','date','type','doi','url','abstract'].map(key=>[key,''])),attachments:[],abstractTruncated:false};
 const calls=[],notices=[],locks=[];let answer={state:{items:[{...item,ai:{result:'Saved answer'}}]},revision:2};
 const host={...dom,workspace:{data:{items:[item]},revision:1,busy:false},session:{user:{id:'user'},epoch:1,expired:false},libraryDrafts:new Map(),aiConfirmation:null,
 readProviderConfig:async()=>({secureStorage:true,providers:[provider]}),api:async(path,options)=>{calls.push([path,JSON.parse(options.body)]);return path==='/api/ai/prepare'?prepared:answer},
 lock:value=>{host.workspace.busy=value;locks.push(value)},notify:message=>notices.push(message),render:()=>calls.push(['render']),verifyLibraryMutation:async result=>result,
 confirmAIAction:async()=>true,providerConsentDetails:()=>document.createElement('div'),appendFixedAIRules:()=>{},providerSnapshot:p=>({providerId:p.id})};
 return {host,item,provider,prepared,calls,notices,locks,controller:createItemAIController(host),answer:value=>{answer=value}};
}
await test('item analysis preserves confirmed request fingerprints and saves verified result',async()=>{
 const f=fixture();await f.controller.runItemAI('paper');assert.equal(f.host.workspace.revision,2);
 const request=f.calls.find(([path])=>path==='/api/ai')[1];assert.equal(request.expectedInputFingerprint,'input-hash');assert.equal(request.expectedTemplateHash,'template-hash');assert.equal(request.expectedRequestTemplateHash,'request-hash');assert.deepEqual(request.expectedAttachmentIds,[]);assert.equal(request.confirmed,true);assert.deepEqual(f.locks,[true,false,true,false]);
});
await test('dirty drafts and cancellation never invoke model generation',async()=>{
 const f=fixture();f.host.libraryDrafts.set('paper',{dirty:true});await f.controller.runItemAI('paper');assert.deepEqual(f.calls,[]);
 f.host.libraryDrafts.clear();f.host.confirmAIAction=async()=>false;await f.controller.runItemAI('paper');assert.equal(f.calls.filter(([path])=>path==='/api/ai').length,0);
});
await test('old provider load does not prepare or unlock another session task',async()=>{
 const f=fixture(),wait=deferred();f.host.readProviderConfig=()=>wait.promise;const pending=f.controller.runItemAI('paper');f.host.session.epoch++;wait.resolve({secureStorage:true,providers:[f.provider]});await pending;assert.deepEqual(f.calls,[]);assert.deepEqual(f.locks,[true]);assert.equal(f.host.providerConfig,undefined);
});
await test('changes while confirming cancel generation and old account errors stay silent',async()=>{
 for(const change of [f=>f.host.session.epoch++,f=>f.host.workspace.revision++,f=>f.host.workspace.data={items:[]},f=>f.host.libraryDrafts.set('paper',{dirty:true})]){
  const f=fixture(),wait=deferred();f.host.confirmAIAction=()=>wait.promise;const pending=f.controller.runItemAI('paper');await tick();change(f);wait.resolve(true);await pending;assert.equal(f.calls.some(([path])=>path==='/api/ai'),false);
  if(f.host.session.epoch!==1)assert.deepEqual(f.notices,[]);
 }
});
await test('late generation response cannot install state after account switch',async()=>{
 const f=fixture(),wait=deferred(),api=f.host.api;f.host.api=(path,options)=>path==='/api/ai'?wait.promise:api(path,options);const pending=f.controller.runItemAI('paper');await tick();f.host.session.epoch++;const latest={items:[]};f.host.workspace.data=latest;wait.resolve({state:{items:[f.item]},revision:20});await pending;assert.equal(f.host.workspace.data,latest);assert.deepEqual(f.locks,[true,false,true]);
});
await test('unsaved output is copyable only in its original session',async()=>{
 const f=fixture();f.answer({state:f.host.workspace.data,revision:1,unsavedAI:{result:'Unsaved answer'},warning:'Copy this'});await f.controller.runItemAI('paper');assert.equal(document.querySelector('textarea').value,'Unsaved answer');document.querySelector('dialog').close();f.host.session.epoch++;f.controller.showUnsavedAI('paper');assert.equal(document.querySelector('dialog').open,false);
});
await test('preparation rejects changed providers and mismatched attachments before consent',()=>{
 const f=fixture();assert.throws(()=>f.controller.validateAIPreparation({...f.prepared,requestProvider:{...f.provider,model:'other'}},f.item,1,f.provider),/AI 服务已变化/);
 assert.throws(()=>f.controller.validateAIPreparation(f.prepared,{...f.item,attachments:[{id:'file'}]},1,f.provider),/附件准备响应不完整/);
});
await test('verification cannot regress a newer workspace revision',async()=>{
 const f=fixture(),wait=deferred();f.host.verifyLibraryMutation=()=>wait.promise;const pending=f.controller.runItemAI('paper');await tick();f.host.workspace.revision=8;const latest=f.host.workspace.data;wait.resolve({state:{items:[]},revision:2});await pending;assert.equal(f.host.workspace.revision,8);assert.equal(f.host.workspace.data,latest);
});
await test('successful analysis clears the earlier unsaved-result reminder',async()=>{
 const f=fixture();f.answer({state:f.host.workspace.data,revision:1,unsavedAI:{result:'Old unsaved answer'}});await f.controller.runItemAI('paper');document.querySelector('dialog').close();
 f.answer({state:{items:[{...f.item,ai:{result:'Saved'}}]},revision:2});await f.controller.runItemAI('paper');f.controller.showUnsavedAI('paper');assert.equal(document.querySelector('dialog').open,false);
});
window.happyDOM.abort();
