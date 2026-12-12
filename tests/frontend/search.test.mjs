import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp, rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
import {searchResults} from '../../ui/features/search/model.js';
const temp = await mkdtemp(new URL('../../.frontend-search-', import.meta.url).pathname);
await build({entryPoints:['ui/features/search/controller.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window = new Window({url:'https://knowhow.test'});
for (const key of ['document','HTMLElement','HTMLDialogElement','Event','KeyboardEvent','MouseEvent']) globalThis[key] = window[key];
globalThis.window = window;
const {createSearchController} = await import(pathToFileURL(temp + '/controller.js'));
const tick = () => new Promise(resolve => setTimeout(resolve, 30));
function fixture() {
  document.body.innerHTML = '<button id="quickSearch">搜索</button><dialog id="searchDialog"><input id="searchInput"><div id="searchResults" role="listbox"></div></dialog>';
  const opened = [], workspace = {data:{topics:[{id:'t',title:'问题',question:'neural evidence'}]}};
  let items = [{id:'a',title:'Alpha',authors:'Author'},{id:'b',title:'Beta',abstract:'neural evidence'}];
  const session = {epoch:1,user:{id:'u'},expired:false}, $ = selector => document.querySelector(selector);
  const controller = createSearchController({$,workspace,session,icons:{},liveItems:()=>items,openNote:id=>opened.push(['note',id]),openItem:id=>opened.push(['item',id]),openTopic:id=>opened.push(['topic',id])});
  return {controller,workspace,session,$,opened,setItems:next=>{items=next},input:$('#searchInput'),dialog:$('#searchDialog')};
}
function key(f, key, extra={}) {f.input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}))}
function query(f, value) {f.input.value=value;f.input.dispatchEvent(new Event('input',{bubbles:true}))}
try {
await test('search includes saved notes and project questions among many matching papers',()=>{
  const items=Array.from({length:45},(_,i)=>({id:String(i),title:'Evidence '+i}));
  const notes=[{id:'n',body:'# Reading\nEvidence [source](knowhow-source:encoded)'},{id:'trash',body:'Evidence',deletedAt:'2026'}];
  const topics=[{id:'t',title:'Project',project:{questions:[{text:'Evidence?'}]}}];
  const results=searchResults('evidence',items,topics,notes);
  assert.equal(results.length,30);
  assert.ok(results.some(r=>r.kind==='topic'&&r.hit==='Evidence?'));
  assert.ok(results.some(r=>r.kind==='note'&&r.title==='Reading'&&!r.hit.includes('encoded')));
  assert.ok(!results.some(r=>r.id==='trash'));
});
await test('opening a note rechecks that it is still live',async()=>{
  const f=fixture();const note={id:'n',body:'# Memo\nTraceable evidence'};
  f.workspace.data.notes=[note];f.controller.open();query(f,'Traceable');await tick();
  note.deletedAt='2026';key(f,'Enter');assert.deepEqual(f.opened,[]);
  delete note.deletedAt;query(f,'Memo');await tick();key(f,'Enter');assert.deepEqual(f.opened,[['note','n']]);
});
await test('search preserves metadata matches, topic questions, recent and result caps', () => {
  const items = Array.from({length:40}, (_,i)=>({id:String(i),title:'Title '+i,doi:'10/example'}));
  assert.equal(searchResults('',items,[]).length,6);
  assert.equal(searchResults('10/example',items,[]).length,30);
  assert.match(searchResults('10/example',items,[])[0].hit,/10\/example/);
  assert.equal(searchResults('question',[],[{id:'t',title:'Project',question:'question'}])[0].kind,'topic');
});
await test('keyboard navigation wraps without replacing result buttons or input focus', async () => {
  const f=fixture();f.controller.open();await tick();const first=f.$('.search-row');
  key(f,'ArrowUp');await tick();assert.equal(f.$('.search-row'),first);assert.equal(document.activeElement,f.input);
  assert.equal(f.$('.active').textContent,'Beta');assert.equal(f.input.getAttribute('aria-activedescendant'),f.$('.active').id);
  key(f,'Enter');assert.deepEqual(f.opened,[['item','b']]);assert.equal(f.dialog.open,false);
});
await test('IME enter never opens a result; normal enter opens the queried topic', async () => {
  const f=fixture();f.controller.open();query(f,'问题');await tick();
  f.input.dispatchEvent(new Event('compositionstart'));key(f,'Enter');assert.equal(f.opened.length,0);
  f.input.dispatchEvent(new Event('compositionend'));key(f,'Enter',{isComposing:true});assert.equal(f.opened.length,0);
  key(f,'Enter');assert.deepEqual(f.opened,[['topic','t']]);
});
await test('highlights preserve original Unicode and treat document markup as text', async () => {
  const f=fixture();f.setItems([{id:'x',title:'Ａlpha <img src=x onerror=alert(1)>'}]);f.controller.open();query(f,'alpha');await tick();
  assert.equal(f.$('mark').textContent,'Ａlpha');assert.equal(f.$('img'),null);assert.match(f.$('.search-title').textContent,/<img/);
});
await test('empty results clear active descendant and do not open stale results', async () => {
  const f=fixture();f.controller.open();query(f,'missing');await tick();key(f,'ArrowDown');key(f,'Enter');
  assert.equal(f.opened.length,0);assert.equal(f.input.hasAttribute('aria-activedescendant'),false);assert.ok(f.$('[role=status]'));
});
await test('removed documents and previous-account results cannot navigate', async () => {
  const f=fixture();f.controller.open();await tick();const old=f.$('.search-row');f.setItems([]);old.click();await tick();assert.equal(f.opened.length,0);
  f.setItems([{id:'a',title:'Alpha'}]);f.controller.open();await tick();f.session.epoch++;f.$('.search-row').click();key(f,'Enter');assert.equal(f.opened.length,0);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
