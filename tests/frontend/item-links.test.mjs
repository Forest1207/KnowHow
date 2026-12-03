import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
import {normalizeItemLinks} from '../../ui/features/library/item-links.mjs';
const temp=await mkdtemp(new URL('../../.frontend-item-links-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/ItemLinks.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createItemLinkFields}=await import(pathToFileURL(temp+'/ItemLinks.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const fire=(node,type)=>node.dispatchEvent(new window.Event(type,{bubbles:true}));
function fixture(links=[],topics=[{id:'t',title:'Project'},{id:'x',title:'Other'}]) {
 document.body.innerHTML='<div id="fields"></div>';let changes=0;
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{data:{topics}},$:selector=>document.querySelector(selector),el:(tag,cls)=>{const node=document.createElement(tag);node.className=cls;return node}};
 const read=createItemLinkFields(host,links,null,()=>{changes++});return {host,read,changes:()=>changes,rows:()=>[...document.querySelectorAll('.item-link-row')]};
}
try {
await test('link normalization preserves metadata and merges duplicate evidence',()=>{
 assert.deepEqual(normalizeItemLinks([{topic:'t',relation:'补充',note:' A ',source:'manual'},{topic:'t',relation:'补充',note:'B'},{topic:'t',relation:'补充',note:'A'}],[{id:'t'}]),[{topic:'t',relation:'补充',note:'A\nB',source:'manual'}]);
 assert.throws(()=>normalizeItemLinks([{topic:'missing',relation:'补充'}],[]),/不存在/);assert.throws(()=>normalizeItemLinks([{topic:'t',relation:'bad'}],[{id:'t'}]),/类型/);assert.throws(()=>normalizeItemLinks([{topic:'t',relation:'补充',note:'x'.repeat(1001)}],[{id:'t'}]),/1000/);
});
await test('adding and removing rows preserves other input nodes and focuses remaining row',async()=>{
 const f=fixture([{topic:'t',relation:'补充',note:'First'}]);await tick();const first=f.rows()[0],input=first.querySelector('textarea');input.value='Changed';fire(input,'input');document.querySelector('.item-links > button').click();await tick();assert.equal(f.rows()[0],first);assert.equal(input.value,'Changed');assert.equal(document.activeElement,f.rows()[1].querySelector('select'));
 first.querySelector('button').click();await tick();assert.equal(f.rows().length,1);assert.equal(document.activeElement,f.rows()[0].querySelector('select'));assert.equal(f.read().length,1);f.rows()[0].querySelector('button').click();await tick();assert.equal(document.activeElement,document.querySelector('.item-links > button'));f.read.dispose();
});
await test('note changes persist on native change and defer publication during IME',async()=>{
 const f=fixture([{topic:'t',relation:'补充'}]);await tick();const note=document.querySelector('textarea');fire(note,'compositionstart');note.value='研究';fire(note,'input');fire(note,'change');assert.equal(f.changes(),0);fire(note,'compositionend');await tick();assert.equal(f.changes(),1);assert.equal(f.read()[0].note,'研究');assert.equal(document.querySelector('textarea'),note);f.read.dispose();
});
await test('invalid stored links show inline error without dropping typed evidence',async()=>{
 const f=fixture([{topic:'removed',relation:'补充',note:'Keep me'}]);await tick();const row=f.rows()[0],note=row.querySelector('textarea');assert.equal(row.querySelector('select').value,'removed');fire(note,'change');await tick();assert.match(document.querySelector('[role=alert]').textContent,/不存在/);assert.equal(note.value,'Keep me');assert.equal(f.changes(),0);row.querySelector('select').value='t';fire(row.querySelector('select'),'change');await tick();assert.equal(document.querySelector('[role=alert]'),null);assert.equal(f.changes(),1);f.read.dispose();
});
await test('old sessions and disposed editors cannot publish or read stale links',async()=>{
 const f=fixture([{topic:'t',relation:'补充'}]);await tick();const note=document.querySelector('textarea');f.host.session.epoch++;note.value='late';fire(note,'input');fire(note,'change');assert.equal(f.changes(),0);assert.throws(f.read,/上下文/);f.read.dispose();assert.equal(document.querySelector('.item-link-row'),null);
});
await test('empty project list disables adding relations',async()=>{
 const f=fixture([],[]);await tick();assert.equal(document.querySelector('.item-links > button').disabled,true);document.querySelector('.item-links > button').click();await tick();assert.equal(f.rows().length,0);assert.equal(f.changes(),0);f.read.dispose();
});
await test('detached relation editors release their root and cannot revive on reattachment',async()=>{
 const f=fixture([{topic:'t',relation:'补充'}]);await tick();const section=document.querySelector('.item-links'),note=section.querySelector('textarea');section.remove();await tick();
 assert.equal(section.childElementCount,0);document.querySelector('#fields').append(section);note.value='late';fire(note,'input');fire(note,'change');assert.equal(f.changes(),0);assert.throws(f.read,/上下文/);f.read.dispose();
});
await test('closed dialogs reject relation events immediately and release controls on close',async()=>{
 const f=fixture([{topic:'t',relation:'补充'}]);f.read.dispose();const dialog=document.createElement('dialog');document.body.append(dialog);dialog.append(document.querySelector('#fields'));dialog.showModal();
 const read=createItemLinkFields(f.host,[{topic:'t',relation:'补充'}]);await tick();const section=dialog.querySelector('.item-links:last-child'),note=section.querySelector('textarea');dialog.close();
 note.value='late';fire(note,'input');fire(note,'change');assert.throws(read,/上下文/);dialog.dispatchEvent(new window.Event('close'));assert.equal(section.childElementCount,0);read.dispose();
});
await test('delayed close events do not dispose a newly opened relation editor',async()=>{
 const f=fixture();f.read.dispose();const dialog=document.createElement('dialog');document.body.append(dialog);dialog.append(document.querySelector('#fields'));dialog.showModal();
 const read=createItemLinkFields(f.host,[{topic:'t',relation:'补充'}]);await tick();dialog.dispatchEvent(new window.Event('close'));assert.equal(read().length,1);assert.ok(dialog.querySelector('textarea'));read.dispose();dialog.close();
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
