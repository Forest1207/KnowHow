import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import * as dom from '../../ui/core/dom.js';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const temp=await mkdtemp(new URL('../../.frontend-editor-shell-',import.meta.url).pathname);
await build({entryPoints:['ui/components/editor-controller.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.FormData=window.FormData;
const {createEditorShell}=await import(pathToFileURL(temp+'/editor-controller.js'));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function fixture(){
 document.body.innerHTML='<dialog id="editor"><form id="editForm"><h2 id="modalTitle"></h2><button id="closeEditor" type="button">×</button><div id="fields"></div><div class="modal-actions"><button id="cancelEditor" type="button">取消</button><button id="saveEditor">保存</button></div></form></dialog>';
 const host={...dom,workspace:{busy:false},session:{user:{id:'user'},epoch:1,expired:false},editing:null,editorReturn:null,canvasImportDismiss(){}};
 const controller=createEditorShell(host);controller.bind();
 return {host,controller,dialog:document.querySelector('dialog'),submit:()=>document.querySelector('form').onsubmit({preventDefault(){}})};
}
try{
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
await test('React fields retain native constraints and programmatic changes in FormData',async()=>{
 const f=fixture();let data;f.controller.openEditor('Fields',async value=>{data=value});const text=f.controller.field('body','正文','First\nSecond','textarea',true);text.required=true;text.maxLength=300;text.rows=8;text.value='Edited\nText';const url=f.controller.field('url','网址','https://example.org','url');url.readOnly=true;assert.equal(text.closest('label').className,'wide');assert.equal(text.getAttribute('rows'),'8');assert.equal(text.getAttribute('maxlength'),'300');assert.equal(text.required,true);assert.equal(url.readOnly,true);await f.submit();assert.equal(data.get('body'),'Edited\nText');assert.equal(data.get('url'),'https://example.org');f.dialog.close();
});
await test('close events clean old fields without clearing a replacement dialog',()=>{
 const f=fixture();f.controller.openEditor('Old',()=>{});const old=f.controller.field('old','旧字段','Old');f.dialog.close();f.controller.openEditor('New',()=>{});const next=f.controller.field('next','新字段','New');f.dialog.dispatchEvent(new window.Event('close'));assert.equal(old.isConnected,false);assert.equal(next.isConnected,true);assert.equal(next.value,'New');f.dialog.close();f.dialog.dispatchEvent(new window.Event('close'));assert.equal(next.isConnected,false);assert.equal(f.controller.guard()(),false);
});
await test('IME composition suppresses accidental submit and resets for a replacement form',async()=>{
 const f=fixture();let calls=0;f.controller.openEditor('IME',()=>calls++);const input=f.controller.field('title','标题','');input.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));const key=new window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});input.dispatchEvent(key);assert.equal(key.defaultPrevented,true);await f.submit();assert.equal(calls,0);input.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true}));await f.submit();assert.equal(calls,1);input.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));f.controller.openEditor('New',()=>calls++);await f.submit();assert.equal(calls,2);f.dialog.close();
});
await test('React selects preserve numeric values, safe labels and native FormData',async()=>{
 const f=fixture();let data;f.controller.openEditor('Select',form=>{data=form});const select=f.controller.selectField('level','阶段',[[0,'初始'],[1,'<img>']],0);select.required=true;assert.equal(select.value,'0');assert.equal(select.querySelector('img'),null);select.value='1';await f.submit();assert.equal(data.get('level'),'1');assert.equal(select.required,true);f.dialog.close();
});
await test('updating select options retains focus, handlers and rejects disposed fields',()=>{
 const f=fixture();f.controller.openEditor('Select',()=>{});const select=f.controller.selectField('question','问题',[['one','One']], 'one');let changes=0;select.onchange=()=>changes++;select.focus();assert.equal(f.controller.updateSelectOptions(select,[['two','Two'],['three','Three']],'two'),true);assert.equal(document.activeElement,select);assert.equal(select.value,'two');select.dispatchEvent(new window.Event('change'));assert.equal(changes,1);f.controller.updateSelectOptions(select,[['three','Three']],'missing');assert.equal(select.selectedIndex,-1);f.controller.openEditor('Replacement',()=>{});assert.equal(f.controller.updateSelectOptions(select,[['four','Four']],'four'),false);f.dialog.close();
});
await test('nested evidence selects remain inside their fieldset and are cleaned on close',()=>{
 const f=fixture();f.controller.openEditor('Evidence',()=>{});const area=document.createElement('fieldset');document.querySelector('#fields').append(area);const select=f.controller.selectField('stance:claim','论述',[['支持','支持'],['反对','反对']], '反对',area);assert.equal(select.closest('fieldset'),area);assert.equal(select.value,'反对');f.dialog.close();f.dialog.dispatchEvent(new window.Event('close'));assert.equal(select.isConnected,false);
});
await test('collection checkboxes submit the current multi-selection with safe accessible labels',async()=>{
 const f=fixture();let data;f.controller.openEditor('Collections',form=>{data=form});
 const group=f.controller.checkboxField('collections','所属收藏集（可多选）',[['a','Alpha'],['b','<img src=x>'],['c','Gamma']],['a','c']);
 assert.equal(group.getAttribute('role'),'group');assert.equal(group.getAttribute('aria-label'),'所属收藏集（可多选）');assert.equal(group.querySelector('img'),null);
 const inputs=group.querySelectorAll('input');inputs[0].click();inputs[1].click();await f.submit();assert.deepEqual(data.getAll('collections'),['b','c']);
 inputs[1].click();inputs[2].click();await f.submit();assert.deepEqual(data.getAll('collections'),[]);f.dialog.close();
});
await test('replacement editors reset checkbox drafts and late close events preserve the new group',async()=>{
 const f=fixture();let data;f.controller.openEditor('Old',()=>{});const old=f.controller.checkboxField('collections','Collections',[[1,'One']], [1]);
 old.querySelector('input').click();f.dialog.close();f.controller.openEditor('New',form=>{data=form});const next=f.controller.checkboxField('collections','Collections',[[1,'One']], [1]);
 f.dialog.dispatchEvent(new window.Event('close'));assert.equal(old.isConnected,false);assert.equal(next.isConnected,true);assert.equal(next.querySelector('input').checked,true);await f.submit();assert.deepEqual(data.getAll('collections'),['1']);
 f.dialog.close();f.dialog.dispatchEvent(new window.Event('close'));assert.equal(next.isConnected,false);
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
