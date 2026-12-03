import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import {createEditorShell} from '../../ui/components/editor-controller.js';
const window=new Window();globalThis.document=window.document;globalThis.FormData=window.FormData;
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function fixture(){
 document.body.innerHTML='<dialog id="editor"><form id="editForm"><h2 id="modalTitle"></h2><button id="closeEditor" type="button">×</button><div id="fields"></div><div class="modal-actions"><button id="cancelEditor" type="button">取消</button><button id="saveEditor">保存</button></div></form></dialog>';
 const host={...dom,workspace:{busy:false},session:{user:{id:'user'},epoch:1,expired:false},editing:null,editorReturn:null,canvasImportDismiss(){}};
 const controller=createEditorShell(host);controller.bind();
 return {host,controller,dialog:document.querySelector('dialog'),submit:()=>document.querySelector('form').onsubmit({preventDefault(){}})};
}
await test('editor fields preserve native names/types and submit a FormData snapshot',async()=>{
 const f=fixture();let data;f.controller.openEditor('编辑',async value=>{data=value});const input=f.controller.field('title','标题','Draft');assert.equal(input.type,'text');assert.equal(input.value,'Draft');await f.submit();assert.equal(data.get('title'),'Draft');assert.equal(document.querySelector('form').getAttribute('aria-busy'),'false');
});
await test('save failure stays inline, preserves fields and allows retry',async()=>{
 const f=fixture();let calls=0;f.controller.openEditor('编辑',async()=>{if(++calls===1)throw Error('validation failed')});f.controller.field('title','标题','Keep');await f.submit();const error=document.querySelector('#editorError');assert.equal(error.textContent,'validation failed');assert.equal(error.getAttribute('role'),'alert');assert.equal(document.activeElement,error);assert.equal(document.querySelector('input').value,'Keep');await f.submit();assert.equal(document.querySelector('#editorError'),null);assert.equal(calls,2);
});
await test('duplicate submit waits for the active handler',async()=>{
 const f=fixture(),wait=deferred();let calls=0;f.controller.openEditor('编辑',()=>{calls++;return wait.promise});const pending=f.submit();await f.submit();assert.equal(calls,1);assert.equal(document.querySelector('#saveEditor').disabled,true);wait.resolve();await pending;assert.equal(document.querySelector('#saveEditor').disabled,false);
});
await test('previous form failure cannot alter the replacement form or its saving indicator',async()=>{
 const f=fixture(),old=deferred(),next=deferred();f.controller.openEditor('Old',()=>old.promise);const first=f.submit();const oldGuard=f.controller.guard();f.controller.openEditor('New',()=>next.promise);const second=f.submit();old.reject(Error('old error'));await first;assert.equal(oldGuard(),false);assert.equal(document.querySelector('#editorError'),null);assert.equal(document.querySelector('#saveEditor').disabled,true);next.resolve();await second;
});
await test('closed or previous-account editor ignores late failures and cannot submit',async()=>{
 for(const change of [f=>f.dialog.close(),f=>f.host.session.epoch++]){
  const f=fixture(),wait=deferred();let calls=0;f.controller.openEditor('编辑',()=>{calls++;return wait.promise});const pending=f.submit();change(f);wait.reject(Error('stale'));await pending;await f.submit();assert.equal(calls,1);assert.equal(document.querySelector('#editorError'),null);
 }
});
await test('cancel and Escape retain return-to-reading behavior except while saving',()=>{
 const f=fixture();let returns=0;f.controller.openEditor('编辑',()=>{});f.host.editorReturn=()=>returns++;document.querySelector('#cancelEditor').click();assert.equal(returns,1);const event=new window.Event('cancel',{cancelable:true});f.dialog.dispatchEvent(event);assert.equal(event.defaultPrevented,true);assert.equal(returns,2);f.host.workspace.busy=true;document.querySelector('#cancelEditor').click();assert.equal(f.dialog.open,false);assert.equal(returns,2);
});
window.happyDOM.abort();
