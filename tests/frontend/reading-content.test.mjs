import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
import {createMarkdownViewController} from '../../ui/features/notes/markdownView.js';
import * as dom from '../../ui/core/dom.js';
const temp=await mkdtemp(new URL('../../.frontend-reading-content-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/ReadingContent.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createReadingContentController,renderVersionHistory,disposeVersionHistory}=await import(pathToFileURL(temp+'/ReadingContent.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
function fixture(){
 document.body.innerHTML='<details open><summary>阅读</summary></details>';
 const previews=[],messages=[],runtime={...dom,session:{user:{id:'u'},epoch:1},findReaderAttachment:id=>({id}),previewAttachment:(...args)=>previews.push(args),notify:message=>messages.push(message)};
 runtime.noteLines=createMarkdownViewController(runtime).noteLines;
 return {runtime,previews,messages,parent:document.querySelector('details'),controller:createReadingContentController(runtime)};
}
try{
await test('reading content preserves inline note formatting and escapes raw HTML',async()=>{
 const f=fixture();f.controller.renderReadingContent(f.parent,{id:'a',abstract:'Summary',note:'**Strong**\n[Link](https://example.org) <img src=x>'});await tick();assert.equal(f.parent.querySelector('strong').textContent,'Strong');assert.ok(f.parent.querySelector('br'));assert.equal(f.parent.querySelector('img'),null);assert.equal(f.parent.querySelector('a').href,'https://example.org/');assert.match(f.parent.textContent,/<img src=x>/);f.controller.disposeViews();assert.equal(f.parent.children.length,1);
});
await test('editorial summary is deduplicated while distinct abstracts remain visible',async()=>{
 const f=fixture(),item={id:'a',abstract:'Same   summary',note:'【前沿简报】\n中文摘要：Same summary\n核心发现：Finding\n简评：Review\n适合读者：Researchers'};const view=f.controller.renderReadingContent(f.parent,item);await tick();assert.deepEqual([...f.parent.querySelectorAll('h3')].map(node=>node.textContent),['中文摘要','核心发现','简评','适合读者']);view.update({...item,abstract:'Different abstract'});await tick();assert.equal(f.parent.querySelectorAll('h3').length,5);f.controller.disposeViews();
});
await test('WeChat reading omits duplicate abstract and keeps the note',async()=>{
 const f=fixture();f.controller.renderReadingContent(f.parent,{id:'a',abstract:'Hidden',note:'Visible',provenance:{source:'wechat'}});await tick();assert.ok(!f.parent.textContent.includes('Hidden'));assert.match(f.parent.textContent,/Visible/);f.controller.disposeViews();
});
await test('incremental reading updates preserve open sections and unchanged note link focus',async()=>{
 const f=fixture(),item={id:'a',abstract:'Before',note:'[Link](https://example.org)'};const view=f.controller.renderReadingContent(f.parent,item);await tick();const root=f.parent.querySelector('.library-reading-content'),link=root.querySelector('a');link.focus();view.update({...item,abstract:'After'});await tick();assert.equal(f.parent.querySelector('.library-reading-content'),root);assert.equal(root.querySelector('a'),link);assert.equal(document.activeElement,link);assert.equal(f.parent.open,true);assert.match(f.parent.textContent,/After/);view.update({...item,note:'**Updated note**'});await tick();assert.equal(root.querySelector('strong').textContent,'Updated note');f.controller.disposeViews();
});
await test('PDF source navigation uses existing anchors and rejects old sessions',async()=>{
 const f=fixture(),href='knowhow-source:'+encodeURIComponent(JSON.stringify({id:'pdf',page:3,indices:[1,2]}));f.controller.renderReadingContent(f.parent,{id:'a',note:'[Source]('+href+')'});await tick();const link=f.parent.querySelector('a');link.click();assert.equal(f.previews.length,1);assert.deepEqual(f.previews[0][1],{page:3,indices:[1,2]});f.runtime.session.epoch++;link.click();assert.equal(f.previews.length,1);f.controller.disposeViews();
});
await test('version text is safe and disposing an old view cannot remove its replacement',async()=>{
 const f=fixture(),old=f.controller.renderReadingContent(f.parent,{id:'a',note:'Old'});await tick();f.controller.renderReadingContent(f.parent,{id:'b',note:'New'});await tick();old.dispose();assert.match(f.parent.textContent,/New/);const versions=document.createElement('div');document.body.append(versions);renderVersionHistory(versions,['<script>unsafe</script>',{title:'Version'}]);await tick();assert.equal(versions.querySelector('script'),null);assert.deepEqual([...versions.querySelectorAll('p')].map(node=>node.textContent),['<script>unsafe</script>','{"title":"Version"}']);disposeVersionHistory(versions);assert.equal(versions.childNodes.length,0);f.controller.disposeViews();
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
