import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import * as search from '../../ui/core/search.mjs';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const temp=await mkdtemp(new URL('../../.frontend-file-picker-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/file-picker.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const {createFilePicker}=await import(pathToFileURL(temp+'/file-picker.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function fixture(){
 document.body.innerHTML='';const item={id:'item',title:'Paper',attachments:[{id:'a',name:'Original.pdf',mime:'application/pdf'}]},calls=[],errors=[];
 const host={...dom,...search,hitEl:(tag,cls,text)=>dom.el(tag,cls,text),svg:text=>'<svg>'+text+'</svg>',workspace:{data:{items:[item]},busy:false},session:{user:{id:'user'},epoch:1,expired:false},libraryDrafts:new Map(),liveItems:()=>host.workspace.data.items,
 notify:message=>errors.push(message),saveLibraryDraft:async()=>true,uploadAttachment:async(...args)=>{calls.push(['upload',...args]);return true},renderLibraryResults:()=>calls.push(['render']),previewAttachment:attachment=>calls.push(['preview',attachment])};
 const controller=createFilePicker(host);return {host,item,calls,errors,controller,choose(name='Local.txt'){const file=new window.File(['text'],name,{type:'text/plain'});const event=new window.Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:{files:[file]}});document.querySelector('.mac-file-main').dispatchEvent(event);return file}};
}
await test('picker detects stored MIME and supports recent-file keyboard activation',()=>{
 const f=fixture();assert.equal(f.controller.fileTypeLabel({name:'no-extension',mime:'application/pdf'}),'PDF 文档');f.controller.openMacFilePicker(f.item);
 document.querySelector('[data-attachment-id]').dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert.equal(f.calls[0][0],'preview');assert.equal(f.calls[0][1].id,'a');assert.equal(document.querySelector('dialog'),null);
});
await test('upload failure retains selection and permits retry',async()=>{
 const f=fixture();f.controller.openMacFilePicker(f.item);const file=f.choose();f.host.uploadAttachment=async()=>false;assert.equal(await f.controller.submitMacFile(),false);assert.equal(document.querySelector('dialog').open,true);
 f.host.uploadAttachment=async(id,value)=>{assert.equal(value,file);return true};assert.equal(await f.controller.submitMacFile(),true);assert.equal(document.querySelector('dialog'),null);
});
await test('duplicate picker submit invokes one custom handler',async()=>{
 const f=fixture(),wait=deferred();let calls=0;f.controller.openMacFilePicker(f.item,{onSubmit:()=>{calls++;return wait.promise}});f.choose();const pending=f.controller.submitMacFile();await f.controller.submitMacFile();assert.equal(calls,1);wait.resolve(true);await pending;assert.equal(document.querySelector('dialog'),null);
});
await test('changing file, account or window during draft save cancels the stale upload',async()=>{
 for(const change of [f=>f.choose('Different.txt'),f=>f.host.session.epoch++,f=>f.controller.closeMacFilePicker(),()=>document.querySelector('dialog').remove()]){
  const f=fixture(),wait=deferred();f.host.libraryDrafts.set('item',{dirty:true});f.host.saveLibraryDraft=()=>wait.promise;f.controller.openMacFilePicker(f.item);f.choose();const pending=f.controller.submitMacFile();change(f);wait.resolve(true);assert.equal(await pending,false);assert.equal(f.calls.length,0);f.controller.closeMacFilePicker();
 }
});
await test('old successful submit does not close a replacement picker',async()=>{
 const f=fixture(),wait=deferred();f.controller.openMacFilePicker(f.item,{onSubmit:()=>wait.promise});f.choose();const pending=f.controller.submitMacFile();f.controller.openMacFilePicker(f.item);const latest=document.querySelector('dialog');wait.resolve(true);await pending;assert.equal(document.querySelector('dialog'),latest);assert.equal(latest.open,true);f.controller.closeMacFilePicker();
});
await test('removed recent attachment cannot be opened from a stale row',()=>{
 const f=fixture();f.controller.openMacFilePicker(f.item);const row=document.querySelector('[data-attachment-id]');f.item.attachments=[];row.dispatchEvent(new window.MouseEvent('dblclick',{bubbles:true}));assert.equal(f.calls.length,0);assert.equal(f.errors.length,1);f.controller.closeMacFilePicker();
});
await test('custom upload exception preserves file and reports the error without rejection',async()=>{
 const f=fixture();f.controller.openMacFilePicker(f.item,{onSubmit:async()=>{throw Error('failed')}});f.choose();assert.equal(await f.controller.submitMacFile(),false);assert.equal(document.querySelector('dialog').open,true);assert.deepEqual(f.errors,['failed']);f.controller.closeMacFilePicker();
});
await test('search and selection preserve React row identity and focus',async()=>{
 const f=fixture();f.controller.openMacFilePicker(f.item);const input=document.querySelector('input[type=search]'),row=document.querySelector('[data-attachment-id]');input.focus();input.value='Original';input.dispatchEvent(new window.InputEvent('input',{bubbles:true}));await tick();
 assert.equal(document.querySelector('[data-attachment-id]'),row);assert.equal(document.activeElement,input);row.click();assert.equal(document.querySelector('[data-attachment-id]'),row);assert.equal(row.getAttribute('aria-selected'),'true');assert.equal(document.querySelector('.mac-file-field input').value,'Original.pdf');f.controller.closeMacFilePicker();
});
await test('previous-account and detached picker rows cannot open documents',()=>{
 for(const invalidate of [f=>f.host.session.epoch++,()=>document.querySelector('dialog').remove()]){const f=fixture();f.controller.openMacFilePicker(f.item);const row=document.querySelector('[data-attachment-id]');invalidate(f);row.dispatchEvent(new window.MouseEvent('dblclick',{bubbles:true}));assert.equal(f.calls.length,0);f.controller.closeMacFilePicker()}
});
await rm(temp,{recursive:true,force:true});window.happyDOM.abort();
