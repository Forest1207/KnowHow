import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,validate,validateCollectionHierarchy,MAX_COLLECTION_DEPTH,normalizeLinkedAttachmentUrl,createLinkedAttachment} from './lib/pkm.mjs';

const at='2026-01-01T00:00:00.000Z';
const file={id:'file',name:'paper.pdf',size:7,mime:'application/octet-stream',createdAt:at,legacyField:{preserve:true}};
const item=attachments=>({id:'item',title:'Synthetic article',tags:[],collectionIds:[],links:[],versions:[],attachments});
const state=(collections=[],attachments=[])=>({...emptyState(),collections,items:[item(attachments)]});
const chain=count=>Array.from({length:count},(_,n)=>({id:'c'+n,name:'Collection '+n,...(n?{parentId:'c'+(n-1)}:{})}));
const validLink=()=>({id:'web',kind:'link',url:'https://example.org/paper?q=one%20two#abstract',name:'Publisher page',createdAt:at});
const badState=input=>assert.throws(()=>validate(input),error=>error.status===400);

test('flat collection and stored-file metadata round-trip without migration or added fields',()=>{
 const input=state([{id:'c',name:'Existing collection',description:'A note',extra:{keep:true}}],[file]);
 const output=validate(input);assert.deepEqual(output,input);assert.equal(output.schemaVersion,2);
 assert.equal(Object.hasOwn(output.collections[0],'parentId'),false);
 assert.equal(Object.hasOwn(output.items[0].attachments[0],'kind'),false);
 output.items[0].attachments[0].legacyField.preserve=false;assert.equal(input.items[0].attachments[0].legacyField.preserve,true);
});
test('optional null roots and nested parents round-trip regardless of list order',()=>{
 const collections=[{id:'child',name:'Child',parentId:'root'},{id:'root',name:'Root',parentId:null}];
 assert.deepEqual(validate(state(collections)).collections,collections);
 assert.equal(validateCollectionHierarchy(collections),collections);
});
test('collection hierarchy allows exactly eight levels and rejects the ninth',()=>{
 assert.equal(MAX_COLLECTION_DEPTH,8);
 assert.deepEqual(validate(state(chain(MAX_COLLECTION_DEPTH))).collections,chain(MAX_COLLECTION_DEPTH));
 badState(state(chain(MAX_COLLECTION_DEPTH+1)));
});
for(const parentId of ['missing','',0,{},[],true])test('invalid parent reference rejects '+JSON.stringify(parentId),()=>{
 badState(state([{id:'root',name:'Root',parentId}]));
});
test('self parenting, short cycles and deeper cycles are rejected',()=>{
 for(const collections of [
  [{id:'a',name:'A',parentId:'a'}],
  [{id:'a',name:'A',parentId:'b'},{id:'b',name:'B',parentId:'a'}],
  [{id:'a',name:'A',parentId:'c'},{id:'b',name:'B',parentId:'a'},{id:'c',name:'C',parentId:'b'}],
 ])badState(state(collections));
});
test('stored files and genuine linked attachments coexist without fabricated size or MIME',()=>{
 const input=state([],[file,validLink()]);assert.deepEqual(validate(input),input);
 assert.equal(Object.hasOwn(validate(input).items[0].attachments[1],'size'),false);
 assert.equal(Object.hasOwn(validate(input).items[0].attachments[1],'mime'),false);
});
test('linked attachment constructor uses canonical HTTP(S), trims name and returns only link fields',()=>{
 const input={id:'web',name:' Publisher page ',url:'HTTPS://Example.ORG:443/paper',createdAt:at,size:99};
 assert.deepEqual(createLinkedAttachment(input),{id:'web',kind:'link',url:'https://example.org/paper',name:'Publisher page',createdAt:at});
 assert.equal(input.name,' Publisher page ');
 assert.equal(normalizeLinkedAttachmentUrl('http://example.org/paper'),'http://example.org/paper');
 assert.equal(normalizeLinkedAttachmentUrl('https://example.org'),'https://example.org/');
});
for(const url of [
 '',null,42,'example.org/paper','//example.org/paper','https:example.org/paper','https:///example.org/paper','https:////example.org/paper',
 'file:///Users/me/paper.pdf','/Users/me/paper.pdf','C:\\docs\\paper.pdf',
 'javascript:alert(1)','data:text/html,<script>alert(1)</script>','blob:https://example.org/abc','ftp://example.org/paper',
 'https://user@example.org/paper','https://user:pass@example.org/paper','https://@example.org/paper',
 'https://example.org\\@evil.test/','https://example.org/paper\n','https://example.org/paper\t',' https://example.org',
 'https://example.org/a b','https://','https://example.org:'+99999,'https://example.org/'+'x'.repeat(8000),
])test('linked attachment rejects unsafe or malformed URL '+String(url).slice(0,75),()=>{
 assert.throws(()=>normalizeLinkedAttachmentUrl(url),error=>error.status===400);
 badState(state([],[{...validLink(),url}]));
});
for(const extra of [
 {name:''},{name:'   '},{name:'x'.repeat(201)},{createdAt:'not-a-date'},
 {createdAt:'2026-02-30T00:00:00Z'},{size:1},{mime:'application/pdf'},
 {object_key:'other-owner/private'},{path:'/Users/me/paper.pdf'},
])test('linked attachment rejects ambiguous or invalid metadata '+JSON.stringify(extra),()=>{
 badState(state([],[{...validLink(),...extra}]));
});
test('duplicate attachment IDs across file/link branches are rejected',()=>{
 badState(state([],[file,{...validLink(),id:file.id}]));
});
test('linked references do not weaken file byte size or date validation',()=>{
 for(const change of [{size:0},{size:20*1024*1024+1},{size:'10'},{createdAt:'invalid'}])badState(state([],[{...file,...change},validLink()]));
});
test('linked constructor rejects malformed input and defaults a fresh ID and timestamp',()=>{
 for(const input of [null,[],42,'link'])assert.throws(()=>createLinkedAttachment(input),error=>error.status===400);
 const ref=createLinkedAttachment({name:'Page',url:'https://example.org/'});
 assert.equal(typeof ref.id,'string');assert.ok(ref.id.length>0);assert.ok(Number.isFinite(Date.parse(ref.createdAt)));
 assert.deepEqual(validate(state([],[ref])).items[0].attachments,[ref]);
});
