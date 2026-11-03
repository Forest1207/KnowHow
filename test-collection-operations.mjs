import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,validate,MAX_COLLECTION_DEPTH} from './lib/pkm.mjs';
import {createCollection,renameCollection,moveCollection,copyCollectionSubtree,deleteCollection,deleteCollectionAndItems,previewCollectionDeletion} from './lib/collection-operations.mjs';

const at='2026-01-01T00:00:00.000Z';
const item=(id,collectionIds)=>({id,title:'Article '+id,note:'Do not change',tags:['keep'],collectionIds,links:[],versions:[],attachments:[{id:'file-'+id,name:'paper.pdf',size:8,mime:'application/octet-stream',createdAt:at}],ai:{status:'not_connected'}});
const seed=()=>({...emptyState(),collections:[
 {id:'root',name:'Root',description:'Retain description'},
 {id:'child',name:'Child',parentId:'root'},
 {id:'grandchild',name:'Grandchild',parentId:'child'},
 {id:'sibling',name:'Sibling',parentId:'root'},
 {id:'outside',name:'Outside'},
],items:[item('direct',['root']),item('deep',['grandchild']),item('shared',['child','outside']),item('outside-item',['outside']),item('unfiled',[]),item('multi-inside',['root','child'])]});
const deepFreeze=value=>{if(value&&typeof value==='object'){Object.freeze(value);for(const entry of Object.values(value))deepFreeze(entry)}return value};
const byId=(state,id)=>state.collections.find(c=>c.id===id);
const assertValid=state=>assert.deepEqual(validate(state),state);

test('create and rename preserve existing collections, items, files and input references',()=>{
 const input=deepFreeze(seed()),before=structuredClone(input);
 const next=createCollection(input,{id:'new',name:'  New child  ',parentId:'child',description:'Notes'});
 assert.deepEqual(input,before);assert.deepEqual(next.items,input.items);
 assert.deepEqual(byId(next,'new'),{id:'new',name:'New child',parentId:'child',description:'Notes'});
 const renamed=renameCollection(next,'new','  Renamed  ');assert.equal(byId(renamed,'new').name,'Renamed');assert.equal(byId(next,'new').name,'New child');
 assert.equal(byId(renamed,'new').description,'Notes');assertValid(renamed);
});
test('creating a root leaves parentId absent; duplicate IDs and malformed create arguments fail atomically',()=>{
 const input=seed(),before=structuredClone(input);
 assert.equal(Object.hasOwn(byId(createCollection(input,{id:'new',name:'Root'}),'new'),'parentId'),false);
 for(const options of [null,[],{id:'root',name:'Duplicate'},{id:'n',name:''},{id:'n',name:'N',parentId:'missing'},{id:'n',name:'N',description:42}])assert.throws(()=>createCollection(input,options));
 assert.deepEqual(input,before);
});
test('move keeps descendants and item memberships, and moving to library removes parentId',()=>{
 const input=deepFreeze(seed()),next=moveCollection(input,'child','outside');
 assert.equal(byId(next,'child').parentId,'outside');assert.equal(byId(next,'grandchild').parentId,'child');assert.deepEqual(next.items,input.items);
 const root=moveCollection(next,'child');assert.equal(Object.hasOwn(byId(root,'child'),'parentId'),false);assertValid(root);
});
test('move rejects self, descendants and unknown targets without mutating the original tree',()=>{
 const input=seed(),before=structuredClone(input);
 for(const [id,parentId] of [['root','root'],['root','grandchild'],['child','grandchild'],['root','missing'],['missing','root']])assert.throws(()=>moveCollection(input,id,parentId));
 assert.deepEqual(input,before);
});
test('create and move enforce depth for the complete subtree',()=>{
 const input=emptyState();input.collections=Array.from({length:MAX_COLLECTION_DEPTH},(_,n)=>({id:'c'+n,name:'C'+n,...(n?{parentId:'c'+(n-1)}:{})}));
 input.collections.push({id:'branch',name:'Branch'},{id:'leaf',name:'Leaf',parentId:'branch'});
 assert.throws(()=>createCollection(input,{id:'new',name:'Too deep',parentId:'c7'}),/8/);
 assert.throws(()=>moveCollection(input,'branch','c6'),/8/);
 assert.equal(byId(moveCollection(input,'branch','c5'),'branch').parentId,'c5');
});
test('subtree copy creates a new hierarchy and memberships, not new items or attachment objects',()=>{
 const input=deepFreeze(seed()),next=copyCollectionSubtree(input,'root','outside',{name:'Root copy',idFactory:source=>'copy-'+source.id});
 assert.equal(next.collections.length,input.collections.length+4);assert.equal(next.items.length,input.items.length);
 assert.equal(byId(next,'copy-root').name,'Root copy');assert.equal(byId(next,'copy-root').parentId,'outside');
 assert.equal(byId(next,'copy-child').parentId,'copy-root');assert.equal(byId(next,'copy-grandchild').parentId,'copy-child');
 assert.equal(byId(next,'copy-root').description,'Retain description');
 assert.deepEqual(next.items.find(i=>i.id==='shared').collectionIds,['child','outside','copy-child']);
 assert.deepEqual(next.items.find(i=>i.id==='multi-inside').collectionIds,['root','child','copy-root','copy-child']);
 for(const old of input.items){const copied=next.items.find(i=>i.id===old.id);assert.deepEqual({...copied,collectionIds:old.collectionIds},old)}
 assertValid(next);
});
test('copy does not deduplicate or rewrite pre-existing unrelated memberships',()=>{
 const input=seed();input.items.find(i=>i.id==='outside-item').collectionIds=['outside','outside'];
 const next=copyCollectionSubtree(input,'root',null,{idFactory:c=>'copy-'+c.id});
 assert.deepEqual(next.items.find(i=>i.id==='outside-item'),input.items.find(i=>i.id==='outside-item'));
 assert.equal(Object.hasOwn(byId(next,'copy-root'),'parentId'),false);
});
test('copy ID factory cannot modify source records and collisions are rejected atomically',()=>{
 const input=seed(),before=structuredClone(input);
 const next=copyCollectionSubtree(input,'root',null,{idFactory:c=>{c.name='Attempted mutation';return 'copy-'+c.id}});
 assert.equal(byId(next,'root').name,'Root');assert.equal(byId(next,'copy-root').name,'Root');
 for(const idFactory of [()=> 'outside',()=> 'duplicate',()=> '',()=> null,'invalid'])assert.throws(()=>copyCollectionSubtree(input,'root',null,{idFactory}));
 assert.deepEqual(input,before);
});
test('copy checks target existence and resulting descendant depth',()=>{
 const input=seed();assert.throws(()=>copyCollectionSubtree(input,'root','missing'));
 const deep=emptyState();deep.collections=Array.from({length:8},(_,n)=>({id:'c'+n,name:'C'+n,...(n?{parentId:'c'+(n-1)}:{})}));
 assert.throws(()=>copyCollectionSubtree(deep,'c6','c6',{idFactory:c=>'copy-'+c.id}),/8/);
 assertValid(copyCollectionSubtree(input,'child','child',{idFactory:c=>'copy-'+c.id}));
});
test('deletion preview distinguishes exclusive and shared items in deterministic subtree order',()=>{
 const input=deepFreeze(seed());
 assert.deepEqual(previewCollectionDeletion(input,'root'),{collectionIds:['root','child','sibling','grandchild'],itemIds:['direct','deep','multi-inside'],sharedItemIds:['shared']});
 assert.deepEqual(previewCollectionDeletion(input,'child'),{collectionIds:['child','grandchild'],itemIds:['deep'],sharedItemIds:['shared','multi-inside']});
});
test('plain delete removes subtree and only its memberships, keeping every item and file',()=>{
 const input=deepFreeze(seed()),next=deleteCollection(input,'root');
 assert.deepEqual(next.collections,[{id:'outside',name:'Outside'}]);assert.equal(next.items.length,input.items.length);
 for(const old of input.items){const after=next.items.find(i=>i.id===old.id);assert.deepEqual(after,{...old,collectionIds:old.collectionIds.filter(id=>id==='outside')})}
 assertValid(next);
});
test('delete-with-items removes only exclusive records and preserves shared, unrelated and unfiled records',()=>{
 const input=deepFreeze(seed()),next=deleteCollectionAndItems(input,'root');
 assert.deepEqual(next.items.map(i=>i.id),['shared','outside-item','unfiled']);
 assert.deepEqual(next.items[0],{...input.items.find(i=>i.id==='shared'),collectionIds:['outside']});
 assert.deepEqual(next.items.slice(1),input.items.filter(i=>['outside-item','unfiled'].includes(i.id)));
 assert.deepEqual(next.collections,[{id:'outside',name:'Outside'}]);assertValid(next);
});
test('deleting a child keeps ancestors, siblings and shared items filed in an ancestor',()=>{
 const input=seed(),next=deleteCollectionAndItems(input,'child');
 assert.deepEqual(next.collections.map(c=>c.id),['root','sibling','outside']);
 assert.deepEqual(next.items.find(i=>i.id==='multi-inside').collectionIds,['root']);
 assert.deepEqual(next.items.find(i=>i.id==='shared').collectionIds,['outside']);
 assert.ok(next.items.some(i=>i.id==='direct'));assert.equal(next.items.some(i=>i.id==='deep'),false);
});
test('every operation rejects missing collection IDs and malformed pre-existing state',()=>{
 const input=seed(),before=structuredClone(input);
 for(const operation of [s=>renameCollection(s,'missing','Name'),s=>moveCollection(s,'missing'),s=>copyCollectionSubtree(s,'missing'),s=>deleteCollection(s,'missing'),s=>deleteCollectionAndItems(s,'missing'),s=>previewCollectionDeletion(s,'missing')])assert.throws(()=>operation(input),error=>error.status===404);
 const invalid=seed();invalid.collections[0].parentId='grandchild';
 for(const operation of [s=>createCollection(s,{name:'New'}),s=>renameCollection(s,'root','Name'),s=>moveCollection(s,'child'),s=>copyCollectionSubtree(s,'child'),s=>deleteCollection(s,'child'),s=>deleteCollectionAndItems(s,'child'),s=>previewCollectionDeletion(s,'child')])assert.throws(()=>operation(invalid),error=>error.status===400);
 assert.deepEqual(input,before);
});
test('editing a returned state never mutates source records or nested attachment metadata',()=>{
 const input=seed();input.items[0].attachments[0].extra={keep:true};
 const next=renameCollection(input,'root','Changed');next.items[0].attachments[0].extra.keep=false;
 assert.equal(input.items[0].attachments[0].extra.keep,true);assert.equal(input.collections[0].name,'Root');
});
test('collection IDs that match object prototype keys remain ordinary isolated identities',()=>{
 let input=createCollection(emptyState(),{id:'__proto__',name:'Root'});
 input=createCollection(input,{id:'constructor',name:'Child',parentId:'__proto__'});
 input.items=[item('article',['constructor'])];
 const next=copyCollectionSubtree(input,'__proto__',null,{idFactory:c=>'copy-'+c.id});
 assert.equal(byId(next,'copy-constructor').parentId,'copy-__proto__');
 assert.deepEqual(next.items[0].collectionIds,['constructor','copy-constructor']);
 assert.deepEqual(deleteCollectionAndItems(input,'__proto__').items,[]);assertValid(next);
});
test('collection capacity is checked before any returned state can exceed the model bound',()=>{
 const input=emptyState();input.collections=Array.from({length:10000},(_,n)=>({id:'c'+n,name:'C'+n}));
 assert.throws(()=>createCollection(input,{id:'extra',name:'Extra'}),error=>error.status===400);
 assert.throws(()=>copyCollectionSubtree(input,'c0',null,{idFactory:()=> 'copy'}),error=>error.status===400);
 assert.equal(input.collections.length,10000);
});
