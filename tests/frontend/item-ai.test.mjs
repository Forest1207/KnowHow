import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import {build} from 'esbuild';import {mkdtemp,rm} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
const window=new Window();globalThis.document=window.document;globalThis.window=window;globalThis.MutationObserver=window.MutationObserver;
const temp=await mkdtemp(new URL('../../.frontend-item-ai-',import.meta.url).pathname);await build({entryPoints:['ui/features/library/item-ai.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});const {createItemAIController}=await import(pathToFileURL(temp+'/item-ai.js'));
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
try{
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
await test('analysis consent renders the exact prepared data safely and releases its root',async()=>{
 const f=fixture();let content;f.prepared.metadata.title='<img src=x>';f.prepared.promptPreview='<script>unsafe()</script>';f.prepared.fixedRules.system='Fixed rule';f.prepared.requestLimits.model='request-model';f.prepared.abstractTruncated=true;const attachment={id:'image',name:'Figure',mime:'image/png',size:200,mode:'image',extractionVersion:'1',sha256:'hash'};f.item.attachments=[{id:'image'}];f.prepared.attachments=[attachment];f.host.confirmAIAction=async(title,nodes)=>{content=nodes[0];assert.equal(content.querySelector('img'),null);assert.equal(content.querySelector('script'),null);assert.match(content.textContent,/<img src=x>/);assert.match(content.textContent,/Fixed rule/);assert.match(content.textContent,/request-model/);assert.match(content.textContent,/含 1 张图片/);assert.match(content.textContent,/原始图片内容/);assert.match(content.textContent,/20,000/);return false};await f.controller.runItemAI('paper');assert.equal(content.childNodes.length,0);assert.equal(f.calls.some(([path])=>path==='/api/ai'),false);
});

}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
