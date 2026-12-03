import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-search-filters-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/SearchFilters.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.MutationObserver=window.MutationObserver;
const {createLibrarySearchFilters}=await import(pathToFileURL(temp+'/SearchFilters.js'));
const tick=(ms=30)=>new Promise(resolve=>setTimeout(resolve,ms));
const waitFor=async ready=>{const deadline=Date.now()+2000;while(!ready()){assert.ok(Date.now()<deadline,'React filters did not reach the expected state');await tick(10)}};
function fixture(){
 document.body.innerHTML='<div id="content"><div class="library-toolbar"></div></div>';const calls=[],items=[{tags:['One','One']},{tags:['Two']}];
 const host={session:{user:{id:'u'},epoch:1},route:{view:'library',query:'',tag:''},sort:'recent',liveItems:()=>items,renderLibraryResults:()=>calls.push('list'),renderLibraryTags:()=>calls.push('tags'),el:(tag,cls='')=>{const node=document.createElement(tag);node.className=cls;return node},libraryGlyph:()=>document.createElement('span')};
 const controller=createLibrarySearchFilters(host);document.querySelector('.library-toolbar').append(controller.search,controller.filters);
 return {host,calls,items,controller,input:()=>controller.search.querySelector('input'),open:async()=>{controller.filters.open=true;await waitFor(()=>controller.filters.querySelectorAll('button').length>=2&&items.every(item=>item.tags.every(tag=>[...controller.filters.querySelectorAll('input')].some(input=>input.value===tag))))}};
}
try{
await test('search debounces input and preserves the focused node',async()=>{
 const f=fixture();await tick();const input=f.input();input.focus();for(const value of ['a','ab','abc']){input.value=value;input.dispatchEvent(new window.InputEvent('input',{bubbles:true}))}assert.equal(f.host.route.query,'abc');assert.deepEqual(f.calls,[]);await tick(180);assert.deepEqual(f.calls,['list']);assert.equal(f.input(),input);assert.equal(document.activeElement,input);f.controller.dispose();
});
await test('IME composition defers search until the final text is committed',async()=>{
 const f=fixture();await tick();const input=f.input();input.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true}));input.value='研究';input.dispatchEvent(new window.InputEvent('input',{bubbles:true,isComposing:true}));await tick(170);assert.equal(f.host.route.query,'');assert.equal(f.calls.length,0);input.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true}));await tick(180);assert.equal(f.host.route.query,'研究');assert.deepEqual(f.calls,['list']);f.controller.dispose();
});
await test('filter groups expose selection, focus selected radio, and only expand one group',async()=>{
 const f=fixture();await f.open();const triggers=f.controller.filters.querySelectorAll('button');triggers[0].click();await tick();assert.equal(triggers[0].getAttribute('aria-expanded'),'true');assert.equal(document.activeElement.value,'');const radios=f.controller.filters.querySelectorAll('input');radios[1].click();await tick();assert.equal(f.host.route.tag,'One');assert.deepEqual(f.calls,['list','tags']);assert.equal(f.controller.filters.querySelector('.library-filter-value').textContent,'One');triggers[1].click();await tick();assert.equal(triggers[0].getAttribute('aria-expanded'),'false');assert.equal(triggers[1].getAttribute('aria-expanded'),'true');assert.equal(document.activeElement.value,'recent');f.controller.filters.querySelector('input[value=title]').click();await tick();assert.equal(f.host.sort,'title');f.controller.dispose();
});
await test('opening filters refreshes changed tags and safely retains an active missing tag',async()=>{
 const f=fixture();await f.open();f.controller.filters.open=false;await tick();f.items.splice(0,f.items.length,{tags:['New <img>']});f.host.route.tag='Missing';await f.open();const values=[...f.controller.filters.querySelectorAll('.library-filter-group:first-child input')].map(node=>node.value);assert.deepEqual(values,['','Missing','New <img>']);assert.equal(f.controller.filters.querySelector('img'),null);assert.equal(f.controller.filters.querySelector('.library-filter-value').textContent,'Missing');f.controller.dispose();
});
await test('session changes block queued searches and stale filter actions',async()=>{
 const f=fixture();await f.open();const input=f.input();input.value='pending';input.dispatchEvent(new window.InputEvent('input',{bubbles:true}));f.host.session.epoch++;await tick(180);assert.equal(f.calls.length,0);f.controller.filters.querySelector('input[value=One]').click();await tick();assert.equal(f.host.route.tag,'');assert.equal(f.calls.length,0);f.controller.dispose();
});
await test('detaching the toolbar cancels pending work and unmounts controls',async()=>{
 const f=fixture();await tick();const input=f.input();input.value='pending';input.dispatchEvent(new window.InputEvent('input',{bubbles:true}));document.querySelector('.library-toolbar').remove();await tick(180);assert.equal(f.calls.length,0);assert.equal(f.controller.search.childNodes.length,0);assert.equal(f.controller.filters.querySelectorAll('input').length,0);f.controller.dispose();
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
