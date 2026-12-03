import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
import {hiddenSearchTerms,searchHitSnippet,librarySearchFields} from '../../ui/core/search.mjs';
const temp=await mkdtemp(new URL('../../.frontend-library-table-',import.meta.url).pathname);
await build({entryPoints:['ui/features/library/list.js'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;globalThis.matchMedia=()=>({matches:false});
const {createListController}=await import(pathToFileURL(temp+'/list.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const key=(node,key,extra={})=>node.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));
function fixture() {
 document.body.innerHTML='<div id="workspace"></div><button id="libraryAttachButton"></button><button id="libraryAttachLinkButton"></button>';const calls=[];
 const host={session:{user:{id:'u'},epoch:1,expired:false},workspace:{revision:1,data:{items:[{id:'a',title:'Beta',authors:'Z',tags:[],collectionIds:[],attachments:[{id:'f',name:'File.pdf'}]},{id:'b',title:'Alpha',authors:'A',tags:[],collectionIds:[],attachments:[]}]}},route:{view:'library',collection:'all',selected:null,query:'',tag:''},sort:'',selectedAttachment:null,libraryDrafts:new Map(),TRASH:'trash',
 $:selector=>document.querySelector(selector),el:(tag,cls='',text='')=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node},append:(node,...children)=>node.append(...children),
 btn:(label,action,cls)=>{const button=document.createElement('button');button.textContent=label;button.className=cls;button.onclick=action;return button},
 inCollection:item=>host.route.collection==='trash'?Boolean(item.deletedAt):!item.deletedAt,
 closeReferenceCard:()=>{},closeCollectionMenu:()=>{},disposeAttachmentInfo:()=>{},hiddenSearchTerms,searchHitSnippet,librarySearchFields,
 itemDisplayType:()=> '文献',libraryGlyph:()=>host.el('span'),
 libraryInspector:(node,item)=>node.append(host.el('p','',item.title)),libraryAttachmentInspector:(node,item,file)=>node.append(host.el('p','',file.name)),mountLibraryInspectorRail:()=>{},libraryDraftStatus:()=>{},rememberReading:()=>{},
 openLibraryItemContext:(e,id,file)=>{e.preventDefault();e.stopPropagation();calls.push(['context',id,file])},openTrashContext:e=>{e.preventDefault();calls.push(['trash-menu'])},isContextKey:e=>e.key==='ContextMenu'||e.shiftKey&&e.key==='F10',
 startLibraryDrag:(e,drag)=>calls.push(['drag',drag]),endLibraryDrag:()=>calls.push(['drag-end']),libraryDropTarget:(node,target,current)=>{node.ondrop=()=>{if(current())calls.push(['drop',target])}},trashLibraryItem:id=>calls.push(['trash',id]),render:()=>calls.push(['render'])};
 return {host,calls,controller:createListController(host),rows:()=>[...document.querySelectorAll('tr.item')]};
}
try {
await test('selection and sorting preserve list, row identity, focus and scroll position',async()=>{
 const f=fixture();f.controller.renderLibraryResults();await tick();const list=f.host.$('.list'),row=f.rows()[0];list.scrollTop=44;row.focus();row.click();await tick();assert.equal(f.host.$('.list'),list);assert.equal(f.rows()[0],row);assert.equal(list.scrollTop,44);assert.equal(document.activeElement,row);assert.equal(f.host.route.selected,'a');
 f.host.$('.table-sort').click();await tick();assert.equal(f.rows()[1],row);assert.equal(row.id,'libraryRow-1');assert.equal(f.rows()[0].textContent.includes('Alpha'),true);assert.equal(f.host.$('th').getAttribute('aria-sort'),'ascending');
});
await test('arrow selection focuses committed target and attachment selection keeps parent rows',async()=>{
 const f=fixture();f.controller.renderLibraryResults();await tick();const first=f.rows()[0];key(first,'ArrowDown');await tick();assert.equal(f.host.route.selected,'b');assert.equal(document.activeElement,f.rows()[1]);
 f.host.$('.attachment-count').click();await tick();assert.equal(f.host.route.selected,'a');assert.equal(f.host.selectedAttachment,'f');assert.equal(f.host.route.detailTab,'connections');assert.equal(f.rows()[0],first);assert.equal(f.host.$('#libraryDetail p').textContent,'File.pdf');assert.ok(f.host.$('.library-file-row'));
 key(f.host.$('.library-file-row button'),'F10',{shiftKey:true});assert.deepEqual(f.calls.pop(),['context','a','f']);
});
await test('context, delete, drag and attachment drop dispatch their own actions',async()=>{
 const f=fixture();f.controller.renderLibraryResults();await tick();const row=f.rows()[0];key(row,'ContextMenu');key(row,'Delete');row.dispatchEvent(new window.Event('dragstart',{bubbles:true}));row.dispatchEvent(new window.Event('drop',{bubbles:true}));
 assert.deepEqual(f.calls,[['context','a',undefined],['trash','a'],['drag',{kind:'item',id:'a',label:'Beta',from:'all'}],['drop',{kind:'item',id:'a'}]]);
});
await test('old session, route and dataset cannot trigger visible stale row actions',async()=>{
 for(const change of ['session','view','data','query']){
  const f=fixture();f.controller.renderLibraryResults();await tick();const row=f.rows()[0];
  if(change==='session')f.host.session.epoch++;if(change==='view')f.host.route.view='topics';if(change==='data')f.host.workspace.data={items:[]};if(change==='query')f.host.route.query='missing';
  row.click();key(row,'Delete');row.dispatchEvent(new window.Event('drop',{bubbles:true}));assert.equal(f.host.route.selected,null);assert.deepEqual(f.calls,[]);
 }
});
await test('search highlights text safely and empty results provide filter reset',async()=>{
 const f=fixture();f.host.workspace.data.items[0].title='Ａlpha <img src=x>';f.host.route.query='alpha';f.controller.renderLibraryResults();await tick();assert.equal(f.host.$('mark').textContent,'Ａlpha');assert.equal(f.host.$('img'),null);
 f.host.route.query='missing';f.controller.renderLibraryResults();await tick();assert.equal(f.rows().length,0);assert.equal(f.host.$('.library-empty p').textContent,'没有匹配的条目');f.host.$('.library-empty button').click();assert.equal(f.host.route.query,'');assert.deepEqual(f.calls,[['render']]);
});
await test('trash and unsaved drafts do not expose destructive row actions',async()=>{
 const f=fixture();f.host.route.collection='trash';f.host.workspace.data.items[0].deletedAt='now';f.controller.renderLibraryResults();await tick();key(f.rows()[0],'Delete');assert.deepEqual(f.calls,[]);key(f.host.$('.list'),'ContextMenu');assert.deepEqual(f.calls,[['trash-menu']]);
 f.rows()[0].dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));assert.deepEqual(f.calls.pop(),['context','a',undefined]);assert.equal(f.calls.length,1);
 f.host.route.collection='all';f.host.route.selected='draft';f.host.libraryDrafts.set('draft',{owner:'u',epoch:1,isNew:true,dirty:true,item:{id:'draft',title:'Draft',tags:[],attachments:[]}});f.controller.renderLibraryResults();await tick();const draft=f.rows().find(row=>row.dataset.itemId==='draft');assert.equal(draft.getAttribute('draggable'),'false');key(draft,'Delete');assert.equal(f.calls.length,1);assert.equal(f.host.$('#libraryAttachButton').disabled,true);
});
await test('sorting and saved metadata refresh preserve input selection and collapsed sections',async()=>{
 const f=fixture();let disposed=0;f.host.disposeAttachmentInfo=()=>disposed++;
 f.host.libraryInspector=(node,item)=>{const details=f.host.el('details'),input=f.host.el('textarea');input.value=item.title;details.append(input);node.append(details)};
 f.host.route.selected='a';f.controller.renderLibraryResults();await tick();const inspector=f.host.$('#libraryDetail'),input=f.host.$('textarea');input.focus();input.setSelectionRange(1,3);inspector.scrollTop=24;
 f.host.sort='title';f.controller.renderLibraryResults();await tick();assert.equal(f.host.$('#libraryDetail'),inspector);assert.equal(f.host.$('textarea'),input);assert.equal(document.activeElement,input);assert.equal(input.selectionStart,1);assert.equal(input.selectionEnd,3);assert.equal(inspector.scrollTop,24);assert.equal(f.host.$('details').open,false);assert.equal(disposed,1);
 f.host.workspace.data=structuredClone(f.host.workspace.data);f.host.workspace.data.items[0].title='Saved';f.host.workspace.revision++;f.controller.refreshLibraryList();await tick();assert.equal(f.host.$('textarea'),input);assert.equal(document.activeElement,input);assert.equal(f.rows().find(row=>row.dataset.itemId==='a').querySelector('.library-title-text').textContent,'Saved');assert.equal(disposed,1);f.host.sort='author';f.controller.renderLibraryResults();await tick();assert.equal(f.host.$('textarea'),input);
});
await test('existing row actions remain usable after a draft save replaces the workspace',async()=>{
 const f=fixture();f.controller.renderLibraryResults();await tick();const row=f.rows()[0];f.host.workspace.data=structuredClone(f.host.workspace.data);f.host.workspace.revision++;row.click();await tick();assert.equal(f.host.route.selected,'a');
});
await test('changed attachments and switching item still replace the inspector',async()=>{
 const f=fixture();f.host.route.selected='a';f.controller.renderLibraryResults();await tick();const before=f.host.$('#libraryDetail');f.host.workspace.data.items[0].attachments.push({id:'new',name:'New.pdf'});f.controller.refreshLibraryList();await tick();assert.notEqual(f.host.$('#libraryDetail'),before);
 const next=f.host.$('#libraryDetail');f.rows()[1].click();await tick();assert.notEqual(f.host.$('#libraryDetail'),next);assert.equal(f.host.$('#libraryDetail p').textContent,'Alpha');
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
