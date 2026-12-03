import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {createCollectionController} from '../../ui/features/library/collections.js';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const temp=await mkdtemp(new URL('../../.frontend-collection-actions-',import.meta.url).pathname);
await build({entryPoints:['ui/components/EditorFields.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window(),document=window.document;globalThis.window=window;globalThis.document=document;
const {createEditorFields}=await import(pathToFileURL(temp+'/EditorFields.js'));let previousFields=null;
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}};
function fixture() {
 previousFields?.dispose();document.body.innerHTML='<dialog id="editor"><div id="fields"></div><button id="saveEditor"></button></dialog>';
 const calls=[],notices=[],locks=[];let generation=0,handler;
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{busy:false,revision:3,data:{collections:[{id:'p',name:'Parent'},{id:'c',name:'Child',parentId:'p'},{id:'o',name:'Other'}],items:[{collectionIds:['p']},{collectionIds:['c','o']}]}},route:{collection:'p'},
 $:selector=>document.querySelector(selector),el:(tag,cls='',text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node},
 api:async(url,options)=>{calls.push(JSON.parse(options.body));return {state:{collections:[],items:[]},revision:4}},verifyLibraryMutation:async result=>result,
 lock:value=>{locks.push(value);host.workspace.busy=value},notify:(...args)=>notices.push(args),knownCollection:id=>id==='all'||host.workspace.data.collections.some(row=>row.id===id),render:()=>calls.push('render'),closeCollectionMenu:()=>{},
 openEditor:(name,callback)=>{fields.dispose();generation++;handler=callback;host.$('#fields').replaceChildren();host.$('#editor').showModal()},
 editorGuard:()=>{const own=generation;return ()=>own===generation&&host.$('#editor').open},
 field:(name,label,value)=>{const node=document.createElement('input');node.name=name;node.value=value;host.$('#fields').append(node);return node},
 collectionSubtreeIds:()=>new Set(['p','c']),collectionTreeRows:()=>[{id:'p',name:'Parent',depth:0},{id:'c',name:'Child',depth:1},{id:'o',name:'Other',depth:0}]};
 const fields=createEditorFields(host);previousFields=fields;host.field=fields.field;host.selectField=fields.selectField;host.messageField=fields.messageField;
 host.openLibraryEditor=host.openEditor;
 return {host,calls,notices,locks,controller:createCollectionController(host),submit:()=>handler(new Map([['name',' Renamed '],['parentId','o']]))};
}
try {
await test('collection mutation uses preview revision and repairs deleted navigation',async()=>{
 const f=fixture();assert.equal(await f.controller.collectionCommand('delete',{id:'p',confirmed:true}),true);
 assert.deepEqual(f.calls,[{command:'delete',id:'p',confirmed:true,revision:3},'render']);assert.equal(f.host.route.collection,'all');assert.equal(f.host.workspace.revision,4);assert.deepEqual(f.locks,[true,false]);
});
await test('duplicate collection save waits; failure retains form and allows retry',async()=>{
 const f=fixture(),task=deferred();f.host.api=()=>task.promise;f.controller.collectionEdit('rename','p');const first=f.submit();assert.equal(await f.controller.collectionCommand('rename',{id:'p'}),false);
 task.reject(Error('offline'));await first;assert.equal(f.host.$('#editor').open,true);assert.equal(f.host.$('input').value,'Parent');assert.equal(f.notices[0][0],'offline');assert.deepEqual(f.locks,[true,false]);
 f.host.api=async()=>({state:{collections:[],items:[]},revision:4});await f.submit();assert.equal(f.host.$('#editor').open,false);
});
await test('old session success and failure neither install state nor unlock current account',async()=>{
 for(const failure of [false,true]) {
  const f=fixture(),task=deferred();f.host.api=()=>task.promise;const data=f.host.workspace.data;const pending=f.controller.collectionCommand('delete',{id:'p'});f.host.session.epoch++;
  if(failure)task.reject(Error('offline'));else task.resolve({state:{collections:[],items:[]},revision:4});assert.equal(await pending,false);assert.equal(f.host.workspace.data,data);assert.deepEqual(f.locks,[true]);assert.deepEqual(f.notices,[]);
 }
});
await test('verification cannot apply an obsolete session or regress a newer revision',async()=>{
 for(const change of ['epoch','revision']) {
  const f=fixture(),task=deferred();f.host.verifyLibraryMutation=()=>task.promise;const data=f.host.workspace.data,pending=f.controller.collectionCommand('delete',{id:'p'});await Promise.resolve();
  if(change==='epoch')f.host.session.epoch++;else f.host.workspace.revision=5;
  task.resolve({state:{collections:[],items:[]},revision:4});assert.equal(await pending,false);assert.equal(f.host.workspace.data,data);assert.ok(!f.calls.includes('render'));
 }
});
await test('successful request cannot close a replacement editor',async()=>{
 const f=fixture(),task=deferred();f.host.api=()=>task.promise;f.controller.collectionEdit('rename','p');const pending=f.submit();f.host.openEditor('New',()=>{});
 task.resolve({state:{collections:[],items:[]},revision:4});await pending;assert.equal(f.host.$('#editor').open,true);
});
await test('edit and delete confirmation reject changes since their preview',async()=>{
 for(const action of ['edit','delete']) {
  const f=fixture();if(action==='edit')f.controller.collectionEdit('rename','p');else f.controller.confirmCollectionDelete('p',true);
  f.host.workspace.revision++;await f.submit();assert.equal(f.calls.length,0);assert.equal(f.host.$('#editor').open,true);assert.equal(f.notices.length,1);
 }
});
await test('move choices exclude subtree and delete preview distinguishes shared items',()=>{
 const f=fixture();f.controller.collectionEdit('move','p');assert.equal(f.host.$('select').getAttribute('aria-label'),'位置');assert.deepEqual([...f.host.$('select').children].map(node=>node.value),['','o']);
 f.controller.confirmCollectionDelete('p',true);assert.match(f.host.$('#fields').textContent,/2 个分类/);assert.match(f.host.$('#fields').textContent,/中的 1 条资料/);assert.match(f.host.$('#fields').textContent,/另有 1 条资料/);
});
} finally {previousFields?.dispose();await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
