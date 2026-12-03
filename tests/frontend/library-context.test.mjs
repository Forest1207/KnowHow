import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-library-context-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/ContextMenu.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createLibraryContextController}=await import(pathToFileURL(temp+'/ContextMenu.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const key=value=>document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
function fixture(){
 document.body.innerHTML='<button id="origin">Origin</button><button id="outside">Outside</button>';const calls=[],notices=[];
 const runtime={session:{user:{id:'u'},epoch:1},workspace:{revision:1,busy:false},libraryNavigationKey:()=> 'library/a',notify:message=>notices.push(message),el:(tag,cls='')=>{const node=document.createElement(tag);node.className=cls;return node},libraryGlyph:()=>({innerHTML:'<svg aria-hidden="true"></svg>'})};
 const entries=[{label:'Disabled',disabled:true,action:()=>calls.push('disabled')},{label:'First',action:()=>calls.push('first')},null,{label:'Submenu',children:[{label:'Child disabled',disabled:true},{label:'Child',action:()=>calls.push('child')}]},{label:'Last <img>',danger:true,action:()=>calls.push('last')}];
 const controller=createLibraryContextController(runtime),origin=document.querySelector('#origin');
 return {runtime,calls,notices,entries,origin,controller,open:()=>controller.showLibraryContext({currentTarget:origin,clientX:9999,clientY:9999,preventDefault(){},stopPropagation(){}},'Actions',entries)};
}
try{
await test('menu focuses first enabled action and wraps arrow navigation',async()=>{
 const f=fixture(),menu=f.open();await tick();assert.equal(document.activeElement.textContent,'First');key('ArrowDown');assert.match(document.activeElement.textContent,/Submenu/);key('End');assert.equal(document.activeElement.textContent,'Last <img>');key('ArrowDown');assert.equal(document.activeElement.textContent,'First');key('ArrowUp');assert.equal(document.activeElement.textContent,'Last <img>');assert.equal(menu.querySelector('img'),null);assert.ok(Number.parseFloat(menu.style.left)<window.innerWidth);key('Escape');assert.equal(menu.isConnected,false);assert.equal(document.activeElement,f.origin);
});
await test('keyboard opens a submenu, skips disabled children, and returns to parent',async()=>{
 const f=fixture(),menu=f.open();await tick();key('ArrowDown');const parent=document.activeElement;key('ArrowRight');await tick();assert.equal(parent.getAttribute('aria-expanded'),'true');assert.equal(document.activeElement.textContent,'Child');key('ArrowLeft');await tick();assert.equal(document.activeElement,parent);assert.equal(parent.getAttribute('aria-expanded'),'false');key('ArrowRight');await tick();document.activeElement.click();assert.deepEqual(f.calls,['child']);assert.equal(menu.isConnected,false);assert.equal(document.activeElement,f.origin);
});
await test('revision and navigation changes reject stale menu actions',async()=>{
 const f=fixture();let menu=f.open();await tick();f.runtime.workspace.revision++;menu.querySelectorAll('button')[1].click();assert.equal(f.calls.length,0);assert.equal(f.notices.length,1);assert.equal(menu.isConnected,false);
 menu=f.open();await tick();f.runtime.libraryNavigationKey=()=> 'library/b';menu.querySelectorAll('button')[1].click();assert.equal(f.calls.length,0);assert.equal(f.notices.length,2);f.controller.closeCollectionMenu();
});
await test('same-account session changes reject old actions and new busy state blocks writes',async()=>{
 const f=fixture();let menu=f.open();await tick();f.runtime.session.epoch++;menu.querySelectorAll('button')[1].click();assert.equal(f.calls.length,0);assert.equal(menu.isConnected,false);
 menu=f.open();await tick();f.runtime.workspace.busy=true;menu.querySelectorAll('button')[1].click();assert.equal(f.calls.length,0);assert.equal(menu.isConnected,true);f.controller.closeCollectionMenu();
});
await test('outside click and resize remove menus and do not accumulate handlers',async()=>{
 const f=fixture();let menu=f.open();await tick();document.querySelector('#outside').dispatchEvent(new window.PointerEvent('pointerdown',{bubbles:true}));assert.equal(menu.isConnected,false);
 menu=f.open();await tick();window.dispatchEvent(new window.Event('resize'));assert.equal(menu.isConnected,false);assert.equal(document.activeElement,f.origin);const next=f.open();await tick();f.controller.closeCollectionMenu();document.querySelector('#outside').focus();window.dispatchEvent(new window.Event('resize'));assert.equal(document.activeElement.id,'outside');assert.equal(next.isConnected,false);
});
await test('replacement menus invalidate retained buttons from the earlier menu',async()=>{
 const f=fixture(),old=f.open();await tick();const button=old.querySelectorAll('button')[1];const next=f.open();await tick();button.click();assert.equal(f.calls.length,0);assert.equal(next.isConnected,true);key('Tab');assert.equal(next.isConnected,false);
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
