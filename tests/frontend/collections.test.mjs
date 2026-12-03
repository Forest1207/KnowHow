import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {Window} from 'happy-dom';
import {collectionRows} from '../../ui/features/navigation/collections.js';
const temp=await mkdtemp(new URL('../../.frontend-collections-',import.meta.url).pathname);
await build({entryPoints:['ui/features/navigation/Collections.jsx'],outdir:temp,bundle:true,format:'esm',platform:'node',packages:'external',jsx:'automatic'});
const window=new Window();globalThis.window=window;globalThis.document=window.document;
const {renderCollections}=await import(pathToFileURL(temp+'/Collections.js'));
const tick=()=>new Promise(resolve=>setTimeout(resolve,30));
const key=(node,key,extra={})=>node.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));
function fixture(overrides={}) {
 const host=document.createElement('div');document.body.append(host);const actions=[];
 const rows=[{id:'all',name:'我的文库',depth:-1,count:2,hasChildren:true,expanded:true},{id:'p',name:'Parent',depth:0,count:2,hasChildren:true,expanded:true},{id:'c',name:'Child',depth:1,count:1}];
 const props={rows,inLibrary:true,canDrop:true,icons:{library:'',folder:'',trash:''},onOpen:id=>actions.push(['open',id]),onFold:(...args)=>actions.push(['fold',...args]),onContext:(e,id,trash)=>{e.preventDefault();actions.push(['menu',id,trash])},bindDrop:(node,target)=>{node.ondrop=()=>actions.push(['drop',target]);node.ondragover=()=>{}},onDragStart:(e,target)=>actions.push(['drag',target]),onDragEnd:()=>actions.push(['end']),...overrides};
 const dispose=renderCollections(host,props);return {host,props,actions,dispose:()=>{dispose();host.remove()}};
}
try {
await test('collection model counts unique memberships, excludes trash and preserves folding',()=>{
 const collections=[{id:'p',name:'Parent',depth:0},{id:'c',name:'Child',parentId:'p',depth:1}];
 const rows=collectionRows({collections,visibleRows:collections.slice(0,1),items:[{collectionIds:['p','p']},{collectionIds:['c']},{deletedAt:'now',collectionIds:['p']}],inLibrary:true,selected:'p',folded:new Set(['p']),rootFolded:false});
 assert.equal(rows[0].count,2);assert.equal(rows[1].count,1);assert.equal(rows[1].expanded,false);assert.equal(rows[1].hasChildren,true);assert.equal(rows[1].active,true);assert.equal(rows.length,2);
});
await test('renaming, count refresh and folding retain focused parent and scroll',async()=>{
 const f=fixture();await tick();const row=f.host.children[1],button=row.querySelector('.collection-toggle');button.focus();f.host.scrollTop=40;
 renderCollections(f.host,{...f.props,rows:[f.props.rows[0],{...f.props.rows[1],name:'Renamed',count:3,expanded:false}]});await tick();
 assert.equal(f.host.children[1],row);assert.equal(document.activeElement,button);assert.equal(f.host.scrollTop,40);assert.equal(button.getAttribute('aria-expanded'),'false');assert.equal(button.getAttribute('aria-label'),'展开Renamed');assert.equal(row.querySelector('.collection-count').textContent,'3');assert.equal(f.host.children.length,2);f.dispose();
});
await test('fold, open, arrows and context menu dispatch independently',async()=>{
 const f=fixture();await tick();const row=f.host.children[1],fold=row.querySelector('.collection-toggle'),open=row.querySelector('.collection');
 fold.click();open.click();key(open,'ArrowLeft');key(fold,'ArrowRight');key(open,'F10',{shiftKey:true});
 assert.deepEqual(f.actions,[['fold','p'],['open','p'],['fold','p',false],['fold','p',true],['menu','p',false]]);assert.equal(open.getAttribute('aria-haspopup'),'menu');f.dispose();
});
await test('compact sidebar has separate native buttons and escapes collection names',async()=>{
 const f=fixture({inLibrary:false,canDrop:false});await tick();renderCollections(f.host,{...f.props,rows:[{...f.props.rows[1],name:'<img src=x>'}]});await tick();
 assert.equal(f.host.querySelector('button button'),null);assert.equal(f.host.querySelector('[role=button]'),null);assert.equal(f.host.querySelector('img'),null);const row=f.host.firstChild;assert.equal(row.getAttribute('draggable'),'false');row.querySelector('.collection-toggle').click();assert.deepEqual(f.actions,[['fold','p']]);f.dispose();
});
await test('drag and drop targets are retained then cleaned when mode changes',async()=>{
 const f=fixture();await tick();const root=f.host.firstChild,row=f.host.children[1];assert.equal(root.getAttribute('draggable'),'false');assert.equal(row.getAttribute('draggable'),'true');
 row.dispatchEvent(new window.Event('dragstart',{bubbles:true}));row.dispatchEvent(new window.Event('drop',{bubbles:true}));row.dispatchEvent(new window.Event('dragend',{bubbles:true}));
 assert.deepEqual(f.actions,[['drag',{kind:'collection',id:'p'}],['drop',{kind:'collection',id:'p'}],['end']]);
 row.classList.add('drop-target');renderCollections(f.host,{...f.props,inLibrary:false,canDrop:false});await tick();assert.equal(f.host.children[1],row);assert.equal(row.ondrop,null);assert.equal(row.ondragover,null);assert.equal(row.classList.contains('drop-target'),false);assert.equal(row.getAttribute('draggable'),'false');f.dispose();
});
await test('trash exposes menu and drop target without draggable collection behavior',async()=>{
 const f=fixture({rows:[{id:'trash',trash:true,name:'回收站',depth:0,count:4,active:true}]});await tick();const row=f.host.firstChild,button=row.querySelector('.collection');
 assert.equal(row.getAttribute('draggable'),'false');assert.equal(button.getAttribute('aria-current'),'page');row.dispatchEvent(new window.Event('drop',{bubbles:true}));key(button,'ContextMenu');button.click();
 assert.deepEqual(f.actions,[['drop',{kind:'trash'}],['menu','trash',true],['open','trash']]);f.dispose();assert.equal(row.ondrop,null);
});
} finally {await rm(temp,{recursive:true,force:true});window.happyDOM.abort()}
