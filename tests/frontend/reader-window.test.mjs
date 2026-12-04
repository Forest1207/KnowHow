import {build} from 'esbuild';import {mkdtemp,rm} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
const window = new Window({url:'https://knowhow.test'});
for (const key of ['window','document','localStorage','sessionStorage','CustomEvent','MutationObserver']) globalThis[key] = key === 'window' ? window : window[key];
const temp=await mkdtemp(new URL('../../.frontend-reader-window-',import.meta.url).pathname);await build({entryPoints:['ui/attachment-preview.mjs'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic',external:['/papergraph/*','/pdfjs/*']});
const {openPreview,closePreview,showLibrary,isPreviewOpen,readLimited}=await import(pathToFileURL(temp+'/attachment-preview.js'));
const options={userId:'user',fetcher:async()=>new Response('Text attachment')};
const file={id:'a',name:'test.txt',mime:'text/plain'};
function reset(){closePreview();document.body.innerHTML='<aside>Navigation</aside><main><button id="opener">Read</button></main>'}
try {
await test('reader opens a native modal, renders content, and reuses its tabs after Escape', async()=>{
  reset();await openPreview(file,options);const dialog=document.querySelector('dialog.attachment-reader');
  assert.ok(dialog);assert.equal(dialog.open,true);assert.equal(isPreviewOpen(),true);assert.equal(dialog.querySelector('pre').textContent,'Text attachment');
  const cancel=new window.Event('cancel',{cancelable:true});dialog.dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented,true);assert.equal(dialog.open,false);assert.equal(dialog.hidden,true);assert.equal(isPreviewOpen(),false);
  await openPreview(file,options);assert.equal(document.querySelector('dialog.attachment-reader'),dialog);assert.equal(dialog.open,true);assert.equal(dialog.querySelectorAll('.reader-document-tab').length,1);
});
await test('maximize retains native modality and minimize releases the document scroll lock',async()=>{
  reset();await openPreview(file,options);const dialog=document.querySelector('dialog');dialog.querySelector('.reader-light-max').click();
  assert.equal(dialog.classList.contains('reader-maximized'),true);assert.equal(dialog.open,true);
  dialog.querySelector('.reader-light-min').click();assert.equal(dialog.open,false);assert.equal(document.body.classList.contains('attachment-reader-open'),false);
  await openPreview(file,options);assert.equal(dialog.classList.contains('reader-maximized'),true);
  closePreview();assert.equal(document.querySelector('dialog'),null);
});
await test('account switch disposes the previous window and close clears all tabs',async()=>{
  reset();await openPreview(file,options);const old=document.querySelector('dialog');
  await openPreview({...file,id:'b'},{...options,userId:'another'});assert.equal(old.isConnected,false);assert.equal(old.open,false);
  assert.equal(document.querySelectorAll('.reader-document-tab').length,1);showLibrary();closePreview();assert.equal(document.querySelector('dialog'),null);assert.equal(isPreviewOpen(),false);
});

await test('download progress works with and without a declared length',async()=>{
 for(const length of [null,4]){
  const reports=[],response=new Response(new ReadableStream({start(c){c.enqueue(new Uint8Array([1,2]));c.enqueue(new Uint8Array([3,4]));c.close()}}),{headers:length?{'Content-Length':String(length)}:{}});
  const bytes=await readLimited(response,new AbortController().signal,(read,total)=>reports.push([read,total]));assert.equal(bytes.length,4);assert.ok(reports.length>0);assert.deepEqual(reports.at(-1),[4,length||0]);
 }
});
await test('fresh session offers the last document only for the same owner',async()=>{
 reset();sessionStorage.clear();localStorage.setItem('knowhow-last-reader:user','previous');
 await openPreview(file,{...options,findAttachment:id=>id==='previous'?{id,name:'Previous'}:null,openAttachment(){}});
 assert.match(document.querySelector('.reader-tabs').textContent,/Previous/);
 closePreview();await openPreview(file,{...options,userId:'other',findAttachment:()=>({id:'previous',name:'Previous'})});assert.doesNotMatch(document.querySelector('.reader-tabs').textContent,/Previous/);
});
await test('Escape exits maximized view before hiding the reader',async()=>{
 reset();await openPreview(file,options);const dialog=document.querySelector('dialog');dialog.querySelector('.reader-light-max').click();dialog.dispatchEvent(new window.Event('cancel',{cancelable:true}));assert.equal(dialog.open,true);assert.equal(dialog.classList.contains('reader-maximized'),false);assert.equal(dialog.querySelector('.reader-light-max').getAttribute('aria-pressed'),'false');dialog.dispatchEvent(new window.Event('cancel',{cancelable:true}));assert.equal(dialog.open,false);
});

} finally {closePreview();await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
