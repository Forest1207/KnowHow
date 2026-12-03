import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {mkdtemp,rm} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-notes-runtime-',import.meta.url).pathname);
await build({entryPoints:['ui/features/notes/runtime.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const {createEditorController}=await import(pathToFileURL(temp+'/runtime.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
function fixture(){
 document.body.replaceChildren();const calls=[];const runtime={session:{user:{id:'u'},epoch:1,expired:false},route:{view:'notes'},noteDraft:null};
 const ui={get session(){return runtime.session},get route(){return runtime.route},get noteDraft(){return runtime.noteDraft},get noteSource(){return false},get noteMenu(){return null},set noteMenu(value){},
  el:(tag,className)=>{const node=document.createElement(tag);node.className=className;return node},icons:{code:'<svg></svg>'},noteTitle:body=>body,canvasNoteReturnCurrent:()=>false,newNote:()=>calls.push('new'),toggleNoteSource:()=>calls.push('source')};
 Object.assign(runtime,{chromeRuntime:ui,sidebarRuntime:ui,contextRuntime:ui});return {runtime,calls,controller:createEditorController(runtime)};
}
try{
await test('lazy note runtime keeps live draft accessors and wires React chrome cleanup',async()=>{
 const {runtime,controller,calls}=fixture();const welcome=controller.ui.chrome.mount();document.body.append(welcome);await tick();welcome.querySelector('button').click();assert.deepEqual(calls,['new']);
 runtime.noteDraft={body:'Draft title'};const shell=controller.ui.chrome.mount();document.body.replaceChildren(shell);await tick();assert.equal(shell.querySelector('#noteWindowTitle').textContent,'Draft title');assert.ok(shell.querySelector('#notePage'));
 runtime.noteDraft.body='Edited title';controller.ui.chrome.refresh();await tick();assert.equal(shell.querySelector('#noteWindowTitle').textContent,'Edited title');shell.querySelector('.note-foot-button').click();assert.deepEqual(calls,['new','source']);
 controller.ui.mountNoteStatus(shell.querySelector('#noteStatus'),{text:'Saved',error:false,count:2,actions:[]});await tick();assert.match(shell.textContent,/Saved/);controller.ui.chrome.dispose();assert.equal(shell.querySelector('#noteStatus').childElementCount,0);
});
await test('lazy note runtime chrome observes account replacement and ignores old actions',async()=>{
 const {runtime,controller,calls}=fixture();const shell=controller.ui.chrome.mount();document.body.append(shell);await tick();runtime.session={user:{id:'other'},epoch:2,expired:false};shell.querySelector('button').click();assert.deepEqual(calls,[]);controller.ui.chrome.dispose();
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
