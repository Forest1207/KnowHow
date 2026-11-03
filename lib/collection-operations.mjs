import {validate} from './pkm.mjs';

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const name=value=>{
 if(typeof value!=='string'||!value.trim()||value.length>200)fail('分类名称无效');
 return value.trim();
};
const requireCollection=(state,id)=>{
 const collection=state.collections.find(c=>c.id===id);
 if(!collection)fail('分类不存在',404);
 return collection;
};
function subtreeIds(state,id){
 requireCollection(state,id);
 const children=new Map();
 for(const c of state.collections){
  if(c.parentId==null)continue;
  if(!children.has(c.parentId))children.set(c.parentId,[]);
  children.get(c.parentId).push(c.id);
 }
 const ids=[id];
 for(let index=0;index<ids.length;index++)ids.push(...(children.get(ids[index])||[]));
 return ids;
}
function parent(state,id){if(id!==null&&id!==undefined)requireCollection(state,id)}
function setParent(collection,id){
 if(id===null||id===undefined)delete collection.parentId;
 else collection.parentId=id;
}

// Every operation validates and clones its input before changing anything.
// No helper accesses a database, object store, other workspace, or network.
export function createCollection(state,options={}){
 const next=validate(state);
 if(!options||typeof options!=='object'||Array.isArray(options))fail('分类参数无效');
 const {id=crypto.randomUUID(),parentId,description}=options;
 parent(next,parentId);
 const collection={id,name:name(options.name)};
 if(description!==undefined)collection.description=description;
 setParent(collection,parentId);next.collections.push(collection);
 return validate(next);
}

export function renameCollection(state,id,value){
 const next=validate(state);requireCollection(next,id).name=name(value);
 return validate(next);
}

export function moveCollection(state,id,parentId=null){
 const next=validate(state),collection=requireCollection(next,id);
 parent(next,parentId);setParent(collection,parentId);
 // Validation checks the complete moved subtree's depth, not only its root.
 return validate(next);
}

// Copy the collection tree and memberships, never the library records or
// stored files. Shared item IDs and attachment IDs retain their identities.
// idFactory receives a cloned source collection and must return a fresh ID.
export function copyCollectionSubtree(state,id,parentId=null,options={}){
 const next=validate(state);parent(next,parentId);
 if(!options||typeof options!=='object'||Array.isArray(options))fail('复制分类参数无效');
 const {idFactory=()=>crypto.randomUUID()}=options;
 if(typeof idFactory!=='function')fail('分类 ID 生成器无效');
 const ids=subtreeIds(next,id),sourceById=new Map(next.collections.map(c=>[c.id,c]));
 const existingIds=new Set(sourceById.keys()),mapping=new Map();
 for(const sourceId of ids){
  const freshId=idFactory(structuredClone(sourceById.get(sourceId)));
  if(typeof freshId!=='string'||!freshId.trim()||freshId.length>200||existingIds.has(freshId))fail('复制分类需要新的唯一 ID');
  mapping.set(sourceId,freshId);existingIds.add(freshId);
 }
 for(const sourceId of ids){
  const source=sourceById.get(sourceId),copy=structuredClone(source);
  copy.id=mapping.get(sourceId);
  setParent(copy,sourceId===id?parentId:mapping.get(source.parentId));
  if(sourceId===id&&options.name!==undefined)copy.name=name(options.name);
  next.collections.push(copy);
 }
 for(const item of next.items){
  const additions=new Set(item.collectionIds.filter(sourceId=>mapping.has(sourceId)).map(sourceId=>mapping.get(sourceId)));
  if(additions.size)item.collectionIds.push(...additions);
 }
 return validate(next);
}

function deletionPreview(state,id){
 const collectionIds=subtreeIds(state,id),selected=new Set(collectionIds);
 const itemIds=[],sharedItemIds=[];
 for(const item of state.items){
  if(!item.collectionIds.some(c=>selected.has(c)))continue;
  (item.collectionIds.some(c=>!selected.has(c))?sharedItemIds:itemIds).push(item.id);
 }
 return {collectionIds,itemIds,sharedItemIds};
}

// itemIds means exclusively contained items eligible for delete-with-items.
// sharedItemIds means affected items also filed outside this subtree; keep them.
export function previewCollectionDeletion(state,id){return deletionPreview(validate(state),id)}

function removeCollections(state,collectionIds){
 const selected=new Set(collectionIds);
 state.collections=state.collections.filter(c=>!selected.has(c.id));
 for(const item of state.items)item.collectionIds=item.collectionIds.filter(c=>!selected.has(c));
}

// Both delete actions remove the chosen collection and its descendants.
// Plain deletion unfiles their items but keeps every library record and file.
export function deleteCollection(state,id){
 const next=validate(state),ids=subtreeIds(next,id);
 removeCollections(next,ids);return validate(next);
}

// Explicit delete-with-items removes only records exclusively filed in the
// chosen subtree. Items shared with any remaining collection are retained.
// Blob cleanup, if later implemented, must stay owner-scoped in the API.
export function deleteCollectionAndItems(state,id){
 const next=validate(state),preview=deletionPreview(next,id),items=new Set(preview.itemIds);
 next.items=next.items.filter(item=>!items.has(item.id));
 removeCollections(next,preview.collectionIds);return validate(next);
}
