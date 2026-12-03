const dbName='knowhow-papergraph-v1', storeName='graphs';
export function storedGraph(key,bundle){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(dbName,1);
  req.onupgradeneeded=()=>req.result.createObjectStore(storeName);
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>{
   const db=req.result, write=bundle!==undefined;
   try{const tx=db.transaction(storeName,write?'readwrite':'readonly'),store=tx.objectStore(storeName),r=write?store.put(bundle,key):store.get(key);
    tx.oncomplete=()=>{db.close();resolve(write?undefined:r.result)};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('本机存储不可用'))};
   }catch(error){db.close();reject(error)}
  };
 });
}
export function downloadGraphFile(fileName,content,mime){
 const url=URL.createObjectURL(new Blob([content],{type:mime})), a=document.createElement('a');a.href=url;a.download=fileName;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
