import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-inspector-rail-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/InspectorRail.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createInspectorRailController}=await import(pathToFileURL(temp+'/InspectorRail.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
function fixture(empty=false) {
 document.body.innerHTML='<div id="content"><section id="detail">'+(empty?'':'<h2>Title</h2><details><summary>信息</summary><input value="Keep input"></details><details><summary>笔记</summary><textarea>Keep note</textarea></details>')+'</section></div>';
 const host={session:{user:{id:'u'},epoch:1,expired:false},route:{view:'library',selected:empty?null:'a'},collapsed:false,$:selector=>document.querySelector(selector),el:(tag,cls)=>{const node=document.createElement(tag);node.className=cls;return node},libraryGlyph:()=>document.createElement('span'),librarySectionGlyph:()=> 'info'};
 const detail=document.querySelector('#detail'),sections=[...detail.querySelectorAll('details')],controller=createInspectorRailController(host);controller.mountLibraryInspectorRail(detail,!empty);return {host,detail,sections,controller};
}
try {
await test('collapse updates layout and aria state without replacing form or navigation',async()=>{
 const f=fixture();await tick();const input=f.detail.querySelector('input'),content=f.detail.querySelector('.library-inspector-content'),toggle=f.detail.querySelector('.library-pane-toggle');input.value='Unsaved';content.scrollTop=40;toggle.focus();toggle.click();await tick();assert.equal(f.host.collapsed,true);assert.equal(document.querySelector('#content').dataset.inspectorCollapsed,'true');assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(f.detail.querySelector('input'),input);assert.equal(input.value,'Unsaved');assert.equal(content.scrollTop,40);assert.equal(document.activeElement,toggle);toggle.click();await tick();assert.equal(f.host.collapsed,false);assert.equal(f.detail.querySelector('.library-pane-toggle'),toggle);f.controller.dispose();
});
await test('chapter navigation expands pane and opens the existing details node',async()=>{
 const f=fixture();await tick();let scrolled=0;f.sections[1].scrollIntoView=()=>scrolled++;f.detail.querySelector('.library-pane-toggle').click();await tick();f.detail.querySelector('[aria-label="笔记"]').click();await tick();assert.equal(f.host.collapsed,false);assert.equal(f.sections[1].open,true);assert.equal(scrolled,1);assert.equal(f.sections[1].dataset.sectionLabel,'笔记');assert.equal(document.querySelector('#content').dataset.inspectorCollapsed,'false');f.controller.dispose();
});
await test('empty inspector keeps chapter actions disabled',async()=>{
 const f=fixture(true);await tick();const buttons=[...f.detail.querySelectorAll('button')];assert.equal(buttons.length,8);assert.ok(buttons.slice(1).every(button=>button.disabled&&button.dataset.uiDisabled==='true'));f.controller.dispose();
});
await test('old account, navigation and detached inspector cannot change pane state',async()=>{
 for(const change of ['session','view','item','detach']) {const f=fixture();await tick();const toggle=f.detail.querySelector('.library-pane-toggle');if(change==='session')f.host.session.epoch++;if(change==='view')f.host.route.view='topics';if(change==='item')f.host.route.selected='b';if(change==='detach')f.detail.remove();toggle.click();assert.equal(f.host.collapsed,false);f.controller.dispose()}
});
await test('replacing or disposing rail unmounts old controls',async()=>{
 const f=fixture();await tick();const old=f.detail.querySelector('nav'),next=f.host.el('section','');document.querySelector('#content').append(next);f.controller.mountLibraryInspectorRail(next,false);await tick();assert.equal(old.childNodes.length,0);assert.equal(next.querySelectorAll('button').length,8);f.controller.dispose();assert.equal(next.querySelector('nav').childNodes.length,0);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
