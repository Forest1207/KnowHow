import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-tags-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/tags.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createTagsController,tagCounts}=await import(pathToFileURL(temp+'/tags.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
function fixture() {
 document.body.innerHTML='<div id="libraryTags"></div>';let renders=0;
 const host={session:{user:{id:'u'},epoch:1,expired:false},route:{collection:'all',view:'library',tag:'',selected:'item'},workspace:{data:{items:[{tags:['Alpha','Alpha']},{tags:['Alpha','Beta']},{deletedAt:'now',tags:['Trash']}]}},$:selector=>document.querySelector(selector),inCollection:item=>!item.deletedAt,render:()=>{renders++;controller.renderLibraryTags()}};
 const controller=createTagsController(host);return {host,controller,renders:()=>renders};
}
try {
await test('tags count each item once and respect collection/trash scope',()=>{
 const items=[{tags:['a','a']},{tags:['a','b']},{deletedAt:'now',tags:['c']}];
 assert.deepEqual(tagCounts(items,item=>!item.deletedAt),[['a',2],['b',1]]);assert.deepEqual(tagCounts(items,item=>Boolean(item.deletedAt)),[['c',1]]);
});
await test('tag toggle keeps button identity, focus and scroll while updating pressed state',async()=>{
 const f=fixture();f.controller.renderLibraryTags();await tick();const box=f.host.$('#libraryTags'),button=box.firstChild;button.focus();box.scrollTop=20;button.click();await tick();
 assert.equal(box.firstChild,button);assert.equal(document.activeElement,button);assert.equal(box.scrollTop,20);assert.equal(button.getAttribute('aria-pressed'),'true');assert.equal(f.host.route.tag,'Alpha');assert.equal(f.host.route.selected,null);
 button.click();await tick();assert.equal(button.getAttribute('aria-pressed'),'false');assert.equal(f.host.route.tag,'');assert.equal(f.renders(),2);
});
await test('count updates preserve existing buttons; titles stay text',async()=>{
 const f=fixture();f.controller.renderLibraryTags();await tick();const button=f.host.$('button');f.host.workspace.data.items.push({tags:['Alpha','<img src=x>']});f.controller.renderLibraryTags();await tick();
 assert.equal([...f.host.$('#libraryTags').children].find(node=>node.firstChild.textContent==='Alpha'),button);assert.equal(button.lastChild.textContent,'3');assert.equal(f.host.$('img'),null);
});
await test('old tag handlers ignore changed session, collection, view or removed tag',async()=>{
 for(const change of ['session','collection','view','removed']) {
  const f=fixture();f.controller.renderLibraryTags();await tick();const button=f.host.$('button');
  if(change==='session')f.host.session.epoch++;if(change==='collection')f.host.route.collection='other';if(change==='view')f.host.route.view='topics';if(change==='removed')f.host.workspace.data.items=[];
  button.click();assert.equal(f.renders(),0);assert.equal(f.host.route.tag,'');
 }
});
await test('unloaded and empty workspaces show an accessible empty state',async()=>{
 const f=fixture();f.host.workspace.data=null;f.controller.renderLibraryTags();await tick();assert.equal(f.host.$('[role=status]').textContent,'暂无标签');assert.equal(f.host.$('button'),null);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
