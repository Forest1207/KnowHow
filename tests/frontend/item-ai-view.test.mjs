import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-item-ai-view-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/ItemAI.jsx','ui/features/library/item-ai.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const views=await import(pathToFileURL(temp+'/ItemAI.js'));
const {createItemAIController}=await import(pathToFileURL(temp+'/item-ai.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
function fixture(){
 document.body.innerHTML='<details open><summary>AI 解析</summary></details>';
 const parent=document.querySelector('details'),notices=[];
 const item={id:'paper',ai:{result:'<script>unsafe</script>',status:'stale'},aiHistory:[{capturedAt:'2026-01-01',ai:{result:'Old answer'}}]};
 const runtime={...views,el:(tag,cls)=>{const node=document.createElement(tag);node.className=cls;return node},session:{user:{id:'u'},epoch:1},workspace:{data:{items:[item]}},libraryDrafts:new Map([['paper',{dirty:true}]]),notify:message=>notices.push(message)};
 return {parent,item,runtime,notices,controller:createItemAIController(runtime)};
}
try{
await test('AI view renders safe output and avoids a duplicate section heading',async()=>{
 const f=fixture();f.controller.renderItemAI(f.parent,f.item);await tick();assert.equal(f.parent.querySelector('.ai-result').textContent,'<script>unsafe</script>');assert.equal(f.parent.querySelector('script'),null);assert.equal(f.parent.querySelector('h3'),null);assert.match(f.parent.textContent,/需更新/);assert.match(f.parent.textContent,/历史解析（1）/);f.controller.disposeViews();
});
await test('structured analysis validates schema before replacing the original result',async()=>{
 const f=fixture();const review={schemaVersion:1,...Object.fromEntries(['question','method','conclusions','contribution','limitations'].map(key=>[key,key+' text'])),reading:{verdict:'值得精读',reason:'Useful'}};
 f.item.ai.review=review;f.controller.renderItemAI(f.parent,f.item);await tick();assert.equal(f.parent.querySelectorAll('.ai-review-section').length,6);assert.match(f.parent.textContent,/精读建议 · 值得精读/);
 review.reading.reason='';f.controller.renderItemAI(f.parent,f.item);await tick();assert.equal(f.parent.querySelectorAll('.ai-review-section').length,0);assert.match(f.parent.textContent,/<script>/);f.controller.disposeViews();
});
await test('same-record updates preserve expanded history and focused actions',async()=>{
 const f=fixture();f.controller.renderItemAI(f.parent,f.item);await tick();const history=f.parent.querySelector('.ai-provenance'),version=f.parent.querySelector('.ai-history-version'),button=f.parent.querySelector('.ai-item-actions button');history.open=true;version.open=true;button.focus();f.item.ai.result='Updated';f.controller.renderItemAI(f.parent,f.item);await tick();assert.equal(f.parent.querySelector('.ai-provenance'),history);assert.equal(history.open,true);assert.equal(version.open,true);assert.equal(document.activeElement,button);f.controller.disposeViews();
});
await test('actions preserve draft checks and reject stale sessions or deleted items',async()=>{
 const f=fixture();f.controller.renderItemAI(f.parent,f.item);await tick();const button=f.parent.querySelector('.ai-item-actions button');button.click();assert.equal(f.notices.length,1);f.runtime.session.epoch++;button.click();assert.equal(f.notices.length,1);f.runtime.session.epoch--;f.item.deletedAt='today';button.click();assert.equal(f.notices.length,1);f.controller.disposeViews();
});
await test('replacement records invalidate old callbacks and cleanup preserves outer summary',async()=>{
 const f=fixture();let props;const render=f.runtime.renderItemAIView;f.runtime.renderItemAIView=(container,next)=>{props=next;return render(container,next)};
 const dispose=f.controller.renderItemAI(f.parent,f.item);await tick();const old=props;
 const next={id:'next',ai:{result:'Second'}};f.runtime.workspace.data.items.push(next);f.runtime.libraryDrafts.set('next',{dirty:true});f.controller.renderItemAI(f.parent,next);await tick();old.onRun();assert.equal(f.notices.length,0);dispose();assert.match(f.parent.textContent,/Second/);props.onRun();assert.equal(f.notices.length,1);f.controller.disposeViews();assert.equal(f.parent.children.length,1);assert.equal(f.parent.firstElementChild.tagName,'SUMMARY');props.onRun();assert.equal(f.notices.length,1);
});
}finally{await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
