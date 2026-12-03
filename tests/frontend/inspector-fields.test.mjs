import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
const temp=await mkdtemp(new URL('../../.frontend-inspector-fields-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/InspectorFields.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {createInspectorFields}=await import(pathToFileURL(temp+'/InspectorFields.js'));
const fire=(node,type)=>node.dispatchEvent(new window.Event(type,{bubbles:true}));
function fixture(item={}) {
 document.body.innerHTML='<section id="parent"></section>';const calls=[],draft={item:{id:'a',title:'Original',tags:['one','two'],type:'journal-article',...item},owner:'u',epoch:1};
 const host={session:{user:{id:'u'},epoch:1,expired:false},libraryDrafts:new Map([['a',draft]]),libraryItemTypes:[['journal-article','期刊文章'],['book','图书']],itemDisplayType:item=>item.type,notePlain:value=>value,
 el:(tag,cls='')=>{const node=document.createElement(tag);node.className=cls;return node},updateLibraryDraft:(id,key,value,expected)=>{assert.equal(expected,draft);draft.item[key]=value;calls.push(['update',key,value])},saveLibraryDraft:(id,expected)=>{assert.equal(expected,draft);calls.push(['save',id,draft.composing||false])}};
 return {host,draft,calls,fields:createInspectorFields(host,draft),parent:document.querySelector('#parent')};
}
try {
await test('fields expose synchronous IDs and preserve native input focus/selection',()=>{
 const f=fixture();const input=f.fields.field(f.parent,'title','标题',true);assert.equal(input.tagName,'TEXTAREA');assert.equal(input.id,'libraryField-title');assert.equal(input.getAttribute('aria-label'),'标题');assert.equal(input.value,'Original');input.focus();input.setSelectionRange(1,4);assert.equal(document.activeElement,input);assert.equal(input.selectionStart,1);input.value='Edited';fire(input,'input');fire(input,'blur');assert.deepEqual(f.calls,[['update','title','Edited'],['save','a',false]]);f.fields.dispose();
});
await test('IME blur waits for composition end before saving the final value',()=>{
 const f=fixture();const input=f.fields.field(f.parent,'title','标题',true);fire(input,'compositionstart');input.value='研';fire(input,'input');fire(input,'blur');assert.equal(f.draft.composing,true);assert.ok(!f.calls.some(call=>call[0]==='save'));
 input.value='研究';fire(input,'compositionend');assert.equal(f.draft.composing,false);assert.deepEqual(f.calls.at(-2),['update','title','研究']);assert.deepEqual(f.calls.at(-1),['save','a',false]);f.fields.dispose();
});
await test('tags parse Chinese and ASCII separators; WeChat abstract keeps plain excerpt',()=>{
 const f=fixture({provenance:{source:'wechat'},note:'x'.repeat(400)});const tags=f.fields.field(f.parent,'tags','标签');assert.equal(tags.value,'one, two');tags.value='甲， 乙, ,丙 ';fire(tags,'input');assert.deepEqual(f.draft.item.tags,['甲','乙','丙']);assert.equal(tags.parentElement.className,'library-property library-property-full');
 const abstract=f.fields.field(f.parent,'abstract','摘要',true);assert.equal(abstract.value.length,300);f.fields.dispose();
});
await test('type selector preserves unknown stored types and saves chosen value',()=>{
 const f=fixture({type:'custom-type'});f.fields.type(f.parent);const select=f.parent.querySelector('select');assert.equal(select.value,'custom-type');assert.equal(select.options.length,3);select.value='book';fire(select,'change');assert.deepEqual(f.calls,[['update','type','book'],['save','a',false]]);f.fields.dispose();
});
await test('previous session or replaced draft cannot mutate from old input handlers',()=>{
 for(const change of ['epoch','draft','detached']) {
  const f=fixture();const input=f.fields.field(f.parent,'title','标题');if(change==='epoch')f.host.session.epoch++;if(change==='draft')f.host.libraryDrafts.set('a',{...f.draft});if(change==='detached')f.parent.remove();input.value='stale';fire(input,'input');fire(input,'blur');fire(input,'compositionstart');assert.deepEqual(f.calls,[]);f.fields.dispose();
 }
});
await test('disposing composing fields removes listeners without saving partial text',()=>{
 const f=fixture();const input=f.fields.field(f.parent,'title','标题');fire(input,'compositionstart');fire(input,'blur');f.fields.dispose();assert.equal(f.draft.composing,false);fire(input,'compositionend');fire(input,'input');fire(input,'blur');assert.deepEqual(f.calls,[]);assert.equal(f.parent.querySelector('input'),null);
});
await test('collection checkboxes merge against the latest draft membership',()=>{
 const f=fixture({collectionIds:['a']});f.host.workspace={data:{collections:[{id:'a',name:'A'},{id:'b',name:'<img src=x>'}]}};f.fields.collections(f.parent);assert.equal(f.parent.querySelector('[role=group]').getAttribute('aria-label'),'所属收藏集');const boxes=[...f.parent.querySelectorAll('input')];assert.equal(boxes[0].checked,true);assert.equal(boxes[1].checked,false);assert.equal(f.parent.querySelector('img'),null);
 f.draft.item.collectionIds=['a','external'];boxes[1].click();assert.deepEqual(f.draft.item.collectionIds,['a','external','b']);assert.equal(f.calls.at(-1)[0],'save');f.fields.dispose();
});
await test('removed collections and previous-session checkboxes cannot submit',()=>{
 for(const changed of ['collection','session']) {const f=fixture({collectionIds:[]});f.host.workspace={data:{collections:[{id:'a',name:'A'}]}};f.fields.collections(f.parent);const box=f.parent.querySelector('input');if(changed==='collection')f.host.workspace.data.collections=[];else f.host.session.epoch++;box.click();assert.deepEqual(f.calls,[]);f.fields.dispose()}
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
