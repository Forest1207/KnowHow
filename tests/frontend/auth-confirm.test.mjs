import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {createConfirmSheet} from '../../ui/components/confirm-sheet.js';
import {createOwnerBootstrap} from '../../ui/features/auth/bootstrap.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function fixture(){const calls=[];const host={config:{bootstrapAvailable:true},pending:false,confirm:async()=>true,message:()=>{},setPending:v=>{host.pending=v},request:async(...args)=>calls.push(args),enterWorkspace:async()=>calls.push('enter')};return {host,calls,bootstrap:createOwnerBootstrap(host)}}
await test('owner bootstrap requires confirmation and retains endpoint order',async()=>{
 const f=fixture();assert.equal(await f.bootstrap(),true);assert.deepEqual(f.calls,[['/api/auth/sign-out',{}],['/api/owner/bootstrap',{confirmed:true}],'enter']);assert.equal(f.host.pending,false);
});
await test('cancel and stale login configuration cannot initialize ownership',async()=>{
 const canceled=fixture();canceled.host.confirm=async()=>false;assert.equal(await canceled.bootstrap(),false);assert.deepEqual(canceled.calls,[]);
 for(const change of [f=>f.host.config={bootstrapAvailable:true},f=>f.host.config.bootstrapAvailable=false,f=>f.host.pending=true]){
  const f=fixture(),wait=deferred();f.host.confirm=()=>wait.promise;const pending=f.bootstrap();change(f);wait.resolve(true);assert.equal(await pending,false);assert.deepEqual(f.calls,[]);
 }
});
await test('repeated confirmation cannot bootstrap twice and request failure can retry',async()=>{
 const f=fixture(),wait=deferred();f.host.confirm=()=>wait.promise;const pending=f.bootstrap();assert.equal(await f.bootstrap(),false);wait.resolve(true);await pending;assert.equal(f.calls.length,3);
 const g=fixture();g.host.request=async()=>{throw Error('failed')};assert.equal(await g.bootstrap(),false);assert.equal(g.host.pending,false);g.host.request=async()=>{};assert.equal(await g.bootstrap(),true);
});
const window=new Window({url:'https://knowhow.test'}),document=window.document;
try {
await test('confirmation renders text safely, closes before resolving and restores focus',async()=>{
 const opener=document.createElement('button');document.body.append(opener);opener.focus();const confirm=createConfirmSheet(document);
 const pending=confirm({title:'<img src=x>',message:'<script>no</script>'});const dialog=document.querySelector('dialog');assert.equal(dialog.open,true);assert.equal(dialog.querySelector('img'),null);assert.equal(dialog.querySelector('script'),null);
 dialog.querySelector('form').dispatchEvent(new window.Event('submit',{cancelable:true}));assert.equal(await pending,true);assert.equal(dialog.isConnected,false);assert.equal(document.activeElement,opener);opener.remove();
});
await test('Escape and replacement cancel earlier confirmation without leaking windows',async()=>{
 const confirm=createConfirmSheet(document),first=confirm({title:'One',message:'First'}),second=confirm({title:'Two',message:'Second'});
 assert.equal(await first,false);assert.equal(document.querySelectorAll('dialog').length,1);
 document.querySelector('dialog').dispatchEvent(new window.Event('cancel',{cancelable:true}));assert.equal(await second,false);assert.equal(document.querySelectorAll('dialog').length,0);
});
} finally {window.happyDOM.abort()}
