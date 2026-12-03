import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-identifier-menu-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/IdentifierMenu.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const {createIdentifierMenu}=await import(pathToFileURL(temp+'/IdentifierMenu.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve}};
function fixture(){
 document.body.innerHTML='<div id="content"><details open><summary>Add</summary><div id="panel"></div></details></div>';
 const menu=document.querySelector('details'),panel=document.querySelector('#panel'),calls=[],adds=[];let locks=0,disposed=0;
 const host={session:{user:{id:'u'},epoch:1},workspace:{busy:false},lock:()=>locks++,safeURL:value=>/^https?:\/\//.test(value||'')?value:null,routeToBrowser:()=>{},oaControl:()=>document.createElement('span'),disposeOriginalAccess:()=>disposed++,api:async(path,options)=>{calls.push(JSON.parse(options.body));return {source:'Source',candidates:[{title:'10/example',doi:'10/example',authors:'Author',url:'https://example.org'}]}}};
 const onAdd=async(...args)=>{adds.push(args);return false};const controller=createIdentifierMenu(host,menu,panel,onAdd);
 const query=async value=>{const input=panel.querySelector('input');input.value=value;input.dispatchEvent(new window.Event('input',{bubbles:true}));await tick()};
 const submit=()=>panel.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
 return {host,menu,panel,calls,adds,controller,query,submit,locks:()=>locks,disposed:()=>disposed};
}
try{
await test('identifier lookup is local, preserves input focus, and highlights matching results',async()=>{
 const f=fixture();await tick();const input=f.panel.querySelector('input');input.focus();await f.query('10/example');f.submit();await tick();assert.deepEqual(f.calls,[{identifier:'10/example'}]);assert.equal(f.locks(),0);assert.equal(f.host.workspace.busy,false);assert.equal(document.activeElement,input);assert.match(f.panel.querySelector('.identifier-status').textContent,/1 条结果/);assert.equal(f.panel.querySelector('mark').textContent,'10/example');f.controller.dispose();
});
await test('new queries supersede pending results and same-query submits do not duplicate',async()=>{
 const f=fixture(),one=deferred(),two=deferred();let count=0;f.host.api=()=>++count===1?one.promise:two.promise;await tick();await f.query('first');f.submit();f.submit();await tick();assert.equal(count,1);await f.query('second');f.submit();two.resolve({source:'New',candidates:[{title:'Second'}]});await tick();one.resolve({source:'Old',candidates:[{title:'First'}]});await tick();assert.match(f.panel.textContent,/Second/);assert.ok(!f.panel.textContent.includes('First'));assert.equal(count,2);f.controller.dispose();
});
await test('clearing input prevents a late response from repopulating results',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;await tick();await f.query('query');f.submit();await tick();await f.query('');wait.resolve({candidates:[{title:'Old'}]});await tick();assert.equal(f.panel.querySelectorAll('.identifier-result').length,0);assert.equal(f.panel.querySelector('.identifier-status').hidden,true);f.controller.dispose();
});
await test('expired session and detached menu responses cannot update the view',async()=>{
 const f=fixture(),wait=deferred();f.host.api=()=>wait.promise;await tick();await f.query('query');f.submit();await tick();f.host.session.epoch++;wait.resolve({candidates:[{title:'Wrong session'}]});await tick();assert.ok(!f.panel.textContent.includes('Wrong session'));f.menu.remove();await tick();assert.equal(f.panel.childNodes.length,0);f.controller.dispose();
});
await test('failed and malformed responses leave the search retryable',async()=>{
 const f=fixture();let count=0;f.host.api=async()=>{if(!count++)throw Error('offline');return {}};await tick();await f.query('query');f.submit();await tick();assert.match(f.panel.textContent,/offline/);f.submit();await tick();assert.match(f.panel.textContent,/响应不完整/);assert.equal(f.panel.querySelector('button[type=submit]').disabled,false);f.controller.dispose();
});
await test('candidate actions pass session identity and preserve unsuccessful additions',async()=>{
 const f=fixture();await tick();await f.query('10/example');f.submit();await tick();f.panel.querySelector('.identifier-actions button').click();await tick();assert.equal(f.adds.length,1);assert.equal(f.adds[0][1],'u');assert.equal(f.adds[0][2],1);assert.equal(f.menu.open,true);f.host.session.epoch++;f.panel.querySelector('.identifier-actions button').click();assert.equal(f.adds.length,1);f.controller.dispose();assert.equal(f.disposed(),1);
});
await test('IME confirmation does not submit lookup until composition ends',async()=>{
 const f=fixture();await tick();await f.query('query');const input=f.panel.querySelector('input');input.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));const key=new window.KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true});input.dispatchEvent(key);assert.equal(key.defaultPrevented,true);f.submit();await tick();assert.equal(f.calls.length,0);input.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true}));f.submit();await tick();assert.equal(f.calls.length,1);f.controller.dispose();
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
