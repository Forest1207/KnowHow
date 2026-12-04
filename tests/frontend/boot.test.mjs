import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
import {emptyState} from '../../lib/pkm.mjs';
await test('built workbench boots and lazy routes render with fixture API',async()=>{
 const window=new Window({url:'https://knowhow.test/app',settings:{disableJavaScriptFileLoading:true,disableCSSFileLoading:true}});
 for(const name of ['window','document','location','localStorage','sessionStorage','HTMLElement','HTMLDialogElement','Event','CustomEvent','KeyboardEvent','MouseEvent','Option','File','DOMParser','MutationObserver','ResizeObserver'])Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true,writable:true});
 // Happy DOM lacks the browser Option convenience constructor.
 globalThis.Option=function(text='',value=''){const option=document.createElement('option');option.text=text;option.value=value;return option};
 globalThis.matchMedia=window.matchMedia.bind(window);globalThis.requestAnimationFrame=window.requestAnimationFrame.bind(window);globalThis.cancelAnimationFrame=window.cancelAnimationFrame.bind(window);
 const state=emptyState();state.items=[{id:'fixture-paper',title:'测试文献',type:'journal-article',authors:'Test Author',date:'2026',doi:'',url:'',abstract:'测试摘要',note:'',tags:[],collectionIds:[],links:[],attachments:[],versions:[],provenance:{source:'manual'},ai:{status:'not_connected'}}];state.items.push({...state.items[0],id:'fixture-second',title:'第二篇文献'});state.notes=[{id:'fixture-note',body:'# 测试笔记\n\n保存的正文',createdAt:'2026-01-01',updatedAt:'2026-01-01'}];state.autoBulletin={enabled:false};const errors=[];window.addEventListener('error',event=>errors.push(event.message));
 globalThis.fetch=async path=>{
  const url=String(path);let body;
  if(url==='/api/session')body={user:{id:'fixture-user',displayName:'Test',email:'test@example.test',role:'member'}};
  else if(url==='/api/state')body={state,revision:1,capabilities:{}};
  else if(url.startsWith('/api/providers'))body={providers:[],secureStorage:true};
  else if(url.startsWith('/api/research/conversations'))body={conversations:[]};
  else if(url.startsWith('/api/projects'))body={projects:[]};
  else if(url.startsWith('/api/canvases'))body={canvases:[]};
  else body={};
  return new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
 };
 document.write(await readFile('ui/index.html','utf8'));
 try{
  const entry=(await readdir('public/workbench')).find(name=>/^app-.*\.js$/.test(name));assert.ok(entry);
  await import(pathToFileURL(process.cwd()+'/public/workbench/'+entry));
  const settle=()=>new Promise(resolve=>setTimeout(resolve,180));
  const waitFor=async ready=>{const deadline=Date.now()+3000;while(!ready()){assert.ok(Date.now()<deadline,'Workbench did not reach the expected render state');await new Promise(resolve=>setTimeout(resolve,10))}};await settle();
  assert.equal(document.querySelector('#cloudBadge').textContent,'已连接');await waitFor(()=>document.querySelector('.library-toolbar')&&document.querySelector('#libraryRow-0'));document.querySelector('#libraryRow-0').click();await settle();assert.equal(document.querySelector('#libraryField-title')?.value,'测试文献');assert.equal(document.querySelector('#libraryField-abstract')?.value,'测试摘要');const row=document.querySelector('#libraryRow-0');assert.equal(row.getAttribute('draggable'),'true');row.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));await settle();assert.equal(document.querySelector('#libraryField-title')?.value,'第二篇文献');assert.equal(document.activeElement.id,'libraryRow-1');
  for(const route of ['notes','topics','subscriptions','bulletin','journals','wechat','web','library']){
   window.location.hash='#'+route;window.dispatchEvent(new window.HashChangeEvent('hashchange'));await settle();
   if(route==='notes'){await waitFor(()=>document.querySelector('#notePage h1')&&document.querySelector('[aria-label="源代码模式"]'));assert.equal(document.querySelector('#notePage h1')?.textContent,'测试笔记');document.querySelector('[aria-label="源代码模式"]').click();await settle();assert.equal(document.querySelector('.note-source')?.value,state.notes[0].body);await waitFor(()=>document.querySelector('[aria-label="返回实时预览"]'));document.querySelector('[aria-label="返回实时预览"]').click();await settle();assert.equal(document.querySelector('#notePage h1')?.textContent,'测试笔记');assert.ok(document.querySelector('#noteStatus [role="status"]'));}
   assert.equal(document.body.dataset.view,route);assert.ok(document.querySelector('#content').children.length);assert.equal(document.querySelector('#content').textContent.includes('页面暂时无法加载'),false,route);
  }
  assert.deepEqual(errors,[]);
 }finally{await window.happyDOM.close()}
});
