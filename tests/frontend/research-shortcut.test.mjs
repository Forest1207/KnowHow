import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Window} from 'happy-dom';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const window=new Window();Object.assign(globalThis,{window,document:window.document});
const temp=await mkdtemp(new URL('../../.frontend-shortcut-',import.meta.url).pathname);
await build({entryPoints:['ui/components/ResearchShortcut.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const {mountResearchShortcut}=await import(pathToFileURL(temp+'/ResearchShortcut.js'));
const tick=()=>new Promise(r=>setImmediate(r));
function store(initial){let value=initial;const listeners=new Set();return {getSnapshot:()=>value,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)},update:next=>{value=next;listeners.forEach(fn=>fn())},listeners}}
try{
 await test('inline research expands in place, preserves draft, and restores focus on Escape',async()=>{
  const route=store({view:'notes'}),session=store({epoch:1,user:{id:'one'},expired:false});let draft='',mounted=0,disposed=0;
  const dispose=mountResearchShortcut(document,route,session,node=>{mounted++;const input=document.createElement('textarea');input.value=draft;input.oninput=()=>draft=input.value;node.append(input);return ()=>{disposed++;node.replaceChildren()}});
  for(let i=0;i<50&&!document.querySelector('.research-shortcut');i++)await tick();const trigger=document.querySelector('.research-shortcut');trigger.click();await tick();
  assert.equal(route.getSnapshot().view,'notes');assert.equal(trigger.getAttribute('aria-expanded'),'true');
  const input=document.querySelector('textarea');input.value='Keep my draft';input.dispatchEvent(new window.Event('input'));input.focus();
  input.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await tick();
  assert.equal(document.activeElement,trigger);assert.equal(document.querySelector('textarea'),null);assert.equal(disposed,1);
  trigger.click();await tick();assert.equal(document.querySelector('textarea').value,'Keep my draft');
  route.update({view:'map'});await tick();assert.equal(document.querySelector('textarea'),null);
  route.update({view:'notes'});await tick();assert.equal(document.querySelector('textarea'),null);
  trigger.click();await tick();session.update({epoch:2,user:{id:'two'},expired:false});await tick();assert.equal(document.querySelector('textarea'),null);
  dispose();assert.equal(route.listeners.size,0);assert.equal(session.listeners.size,0);assert.equal(mounted,disposed);
 });
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
