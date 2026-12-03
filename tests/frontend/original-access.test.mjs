import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-original-access-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/original-access.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createOriginalAccessController}=await import(pathToFileURL(temp+'/original-access.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve}};
function fixture(){
 document.body.innerHTML='<details open><summary>附件</summary></details>';
 const item={id:'paper',doi:'10/test',title:'Paper',attachments:[]},calls=[],previews=[];
 const runtime={session:{user:{id:'user'},epoch:1},workspace:{data:{items:[item]},revision:1},el:(tag,cls)=>{const node=document.createElement(tag);node.className=cls;return node},safeURL:value=>/^https?:\/\//.test(value||'')?value:'',routeToBrowser:()=>{},previewAttachment:file=>previews.push(file),api:async(path,options)=>{calls.push(JSON.parse(options.body));return {status:'available',url:'https://example.org/paper.pdf'}}};
 const controller=createOriginalAccessController(runtime);
 const mount=(candidate=item)=>{const box=controller.oaControl(candidate);document.querySelector('details').append(box);return box};
 return {runtime,item,calls,previews,controller,mount};
}
try{
await test('original lookup becomes download action without replacing the surrounding panel',async()=>{
 const f=fixture(),box=f.mount();await tick();const details=document.querySelector('details');box.querySelector('button').click();await tick();assert.equal(f.calls.length,1);assert.equal(f.calls[0].checkOnly,true);assert.equal(box.querySelector('button').textContent,'下载并保存');assert.equal(document.querySelector('details'),details);assert.equal(details.open,true);f.controller.disposeViews();
});
await test('duplicate downloads share one request and expose the saved PDF',async()=>{
 const f=fixture(),box=f.mount(),wait=deferred();f.runtime.api=async()=>{f.calls.push('download');return wait.promise};
 const first=f.controller.attachIdentifierPdf(f.item,'paper'),second=f.controller.attachIdentifierPdf(f.item,'paper');await tick();assert.equal(f.calls.length,1);assert.match(box.textContent,/正在获取全文/);
 const file={id:'pdf/a',name:'paper.pdf',mime:'application/pdf'};wait.resolve({attached:true,state:{items:[{...f.item,attachments:[file]}]},revision:2});await Promise.all([first,second]);await tick();assert.equal(box.querySelector('a').getAttribute('href'),'/api/attachments/pdf%2Fa');box.querySelector('button').click();assert.deepEqual(f.previews,[file]);f.controller.disposeViews();
});
await test('queued downloads skip records removed while an earlier request is pending',async()=>{
 const f=fixture(),wait=deferred(),second={id:'second',doi:'10/second',attachments:[]};f.runtime.workspace.data.items.push(second);f.mount();f.runtime.api=async(path,options)=>{f.calls.push(JSON.parse(options.body));return wait.promise};
 const one=f.controller.attachIdentifierPdf(f.item,'paper'),two=f.controller.attachIdentifierPdf(second,'second');await tick();second.deletedAt='today';wait.resolve({status:'missing'});await Promise.all([one,two]);assert.equal(f.calls.length,1);f.controller.disposeViews();
});
await test('old-session results do not replace workspace state',async()=>{
 const f=fixture(),box=f.mount(),wait=deferred();f.runtime.api=()=>wait.promise;const pending=f.controller.attachIdentifierPdf(f.item,'paper');await tick();f.runtime.session.epoch++;wait.resolve({attached:true,state:{items:[]},revision:99});await pending;assert.equal(f.runtime.workspace.revision,1);f.controller.refresh();assert.equal(box.childNodes.length,0);f.controller.disposeViews();
});
await test('failed downloads show a retry and older revisions cannot roll back state',async()=>{
 const f=fixture(),box=f.mount();let count=0;f.runtime.api=async()=>{if(!count++)throw Error('offline');return {attached:true,state:{items:[]},revision:0}};
 assert.equal(await f.controller.attachIdentifierPdf(f.item,'paper'),false);await tick();assert.match(box.textContent,/offline/);assert.equal(box.querySelector('button').textContent,'重试下载');box.querySelector('button').click();await tick();assert.equal(count,2);assert.equal(f.runtime.workspace.revision,1);assert.equal(f.runtime.workspace.data.items[0],f.item);f.controller.disposeViews();
});
await test('unsafe external URLs are not links and detached controls cannot start requests',async()=>{
 const f=fixture(),box=f.mount({doi:'10/other',url:'javascript:alert(1)'});f.runtime.api=async()=>({status:'available',url:'javascript:alert(1)'});await tick();const button=box.querySelector('button');button.click();await tick();assert.ok([...box.querySelectorAll('a')].every(link=>!link.href.startsWith('javascript:')));box.remove();let called=0;f.runtime.api=async()=>{called++;return {status:'missing'}};box.querySelector('button').click();await tick();assert.equal(called,0);f.controller.refresh();assert.equal(box.childNodes.length,0);f.controller.disposeViews();
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
