import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-sidebar-',import.meta.url).pathname);
await build({entryPoints:['ui/features/navigation/Sidebar.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {renderSidebar,renderHistory}=await import(pathToFileURL(temp+'/Sidebar.js'));
const waitFor=async ready=>{const deadline=Date.now()+2000;while(!ready()){assert.ok(Date.now()<deadline,'React sidebar did not reach the expected state');await new Promise(resolve=>setTimeout(resolve,10))}};
try {
await test('history updates and reorders by ID without losing focused button or scroll',async()=>{
 const host=document.createElement('div');document.body.append(host);const opened=[];
 const props={items:[{id:'a',title:'First'},{id:'b',title:'Second'}],selected:'a',onOpen:id=>opened.push(id)};
 const dispose=renderHistory(host,props);await waitFor(()=>host.children.length===2);const button=host.firstChild;button.focus();host.scrollTop=25;
 renderHistory(host,{...props,items:[props.items[1],{id:'a',title:'Updated'}],selected:'b'});await waitFor(()=>host.lastChild?.textContent==='Updated');
 assert.equal(host.lastChild,button);assert.equal(document.activeElement,button);assert.equal(host.scrollTop,25);assert.equal(button.textContent,'Updated');button.click();assert.deepEqual(opened,['a']);dispose();host.remove();
});
await test('navigation retains focused node and updates active state and callbacks',async()=>{
 const host=document.createElement('div');document.body.append(host);const opened=[];
 const props={views:['bulletin','journals','notes','web'],view:'bulletin',labels:{bulletin:'简报',journals:'期刊'},icons:{bulletin:'',journals:''},onNavigate:id=>opened.push(id)};
 const dispose=renderSidebar(host,props);await waitFor(()=>host.children.length===2);const button=host.children[1];button.focus();
 renderSidebar(host,{...props,view:'journals'});await waitFor(()=>host.children[1]?.getAttribute('aria-current')==='page');assert.equal(host.children.length,2);assert.equal(host.children[1],button);assert.equal(document.activeElement,button);assert.equal(button.getAttribute('aria-current'),'page');button.click();assert.deepEqual(opened,['journals']);dispose();host.remove();
});
await test('history escapes titles, caps entries, and removes deleted nodes',async()=>{
 const host=document.createElement('div');document.body.append(host);const props={items:Array.from({length:40},(_,id)=>({id,title:'<img src=x>'})),onOpen:()=>{}};
 const dispose=renderHistory(host,props);await waitFor(()=>host.children.length===30);assert.equal(host.children.length,30);assert.equal(host.querySelector('img'),null);
 renderHistory(host,{...props,items:[]});await waitFor(()=>host.children.length===0);assert.equal(host.children.length,0);dispose();host.remove();
});
await test('whiteboard controls open the list and disappear outside board mode',async()=>{
 const host=document.createElement('div');document.body.append(host);let opened=0;
 const props={views:[],labels:{},icons:{map:''},showBoards:true,boardHome:true,onBoards:()=>opened++};
 const dispose=renderSidebar(host,props);await waitFor(()=>host.querySelectorAll('button').length===2);for(const button of host.querySelectorAll('button'))button.click();assert.equal(opened,2);
 renderSidebar(host,{...props,showBoards:false});await waitFor(()=>host.children.length===0);assert.equal(host.children.length,0);dispose();host.remove();
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
