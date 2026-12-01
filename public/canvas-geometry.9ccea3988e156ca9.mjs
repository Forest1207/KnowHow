// Geometry patch protocol. Before-values protect an edit against another tab;
// retrying an already accepted patch is a no-op. Never accepts content fields.
const fields={topics:['canvasX','canvasY','canvasW','canvasH'],canvasGroups:['x','y','w','h']};
const tables=Object.keys(fields);
const own=(record,key)=>Object.prototype.hasOwnProperty.call(record,key);
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const position=(table,key)=>fields[table].indexOf(key)<2;
const within=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const fail=(message,status=400,code='canvas_geometry_invalid')=>{throw Object.assign(new Error(message),{status,code})};
const idOK=value=>typeof value==='string'&&value.length>0&&value.length<=200&&!/[\u0000-\u001f\u007f]/.test(value);
const scope=record=>record.parentId||'';
const val=(record,key)=>record[key]??null;
const uniqueRows=records=>{const map=new Map();for(const row of records||[])map.set(row.id,map.has(row.id)?null:row);return map};
const limits=(table,record,key)=>position(table,key)?[-1000000,1000000]:table==='canvasGroups'?[key==='w'?120:100,8000]:[record.canvasShape?40:key==='canvasW'?180:80,record.canvasShape||key==='canvasH'?8000:640];
const decodeShape=(table,edit)=>object(edit)&&Object.keys(edit).every(k=>['table','id','parentId','before','after'].includes(k))&&own(fields,table)&&idOK(edit.id)&&(edit.parentId===''||idOK(edit.parentId))&&object(edit.before)&&object(edit.after);
export const GEOMETRY_LIMIT=10000;
export function geometryDiff(before,after){
 const edits=[];
 for(const table of tables){
  const ids=uniqueRows(before[table]);
  const next=uniqueRows(after[table]);
  for(const [id,old] of ids){
   const target=next.get(id);
   if(!old||!target||scope(old)!==scope(target))continue;
   const from={},to={};
   for(const key of fields[table])if(val(old,key)!==val(target,key)){
    from[key]=val(old,key);to[key]=val(target,key);
   }
   if(Object.keys(to).length)edits.push({table,id,parentId:scope(old),before:from,after:to});
  }
 }
 return edits;
}
export function combineGeometry(old,next){
 const merged=new Map(old.map(e=>[JSON.stringify([e.table,e.id]),e]));
 for(const e of next){
  const key=JSON.stringify([e.table,e.id]),previous=merged.get(key);
  if(!previous||previous.parentId!==e.parentId){merged.set(key,e);continue}
  merged.set(key,{...e,before:{...e.before,...previous.before},after:{...previous.after,...e.after}});
 }
 return [...merged.values()];
}
// Replay only the fields explicitly moved on this page. A missing, ambiguous,
// or reparented row is not the original target and is never written back.
export function rebaseGeometry(workspace,edits){
 const index=Object.fromEntries(tables.map(table=>[table,uniqueRows(workspace[table])]));
 return edits.flatMap(edit=>{
  const row=index[edit.table]?.get(edit.id);
  if(!row||scope(row)!==edit.parentId)return [];
  const before={},after={};
  for(const [key,to] of Object.entries(edit.after)){
   if(!fields[edit.table].includes(key)||!within(to,...limits(edit.table,row,key)))continue;
   const from=val(row,key);
   if(from!==to){before[key]=from;after[key]=to}
  }
  return Object.keys(after).length?[{...edit,before,after}]:[];
 });
}
export function applyGeometry(workspace,edits,{preview=false}={}){
 if(!Array.isArray(edits)||!edits.length||edits.length>GEOMETRY_LIMIT)fail('画布位置批次为空或过大');
 const index=Object.fromEntries(tables.map(table=>[table,uniqueRows(workspace[table])]));
 const patched=Object.fromEntries(tables.map(table=>[table,new Map()]));
 for(const edit of edits){
  const table=edit?.table;
  if(!decodeShape(table,edit))fail('画布改动格式无效');
  const row=index[table].get(edit.id);
  if(!row||scope(row)!==edit.parentId){if(preview)continue;fail('节点已移除或移到其他画布，未覆盖云端内容',409,'canvas_geometry_conflict')}
  const keys=Object.keys(edit.after);
  if(!keys.length||keys.length!==Object.keys(edit.before).length||keys.some(key=>!fields[table].includes(key)||!own(edit.before,key)))fail('只允许更新画布位置和尺寸');
  if(patched[table].has(edit.id))fail('同一节点不能重复写入');
  const next={...row};
  for(const key of keys){
   const from=edit.before[key],to=edit.after[key],current=val(row,key);
   // Legacy coordinates may be fractional; all newly saved coordinates are integers.
   if(!(from===null||typeof from==='number'&&Number.isFinite(from))||!within(to,...limits(table,row,key)))fail('画布位置或尺寸超出范围');
   if(!preview&&current!==from&&current!==to)fail('另一个页面改过同一位置，未覆盖任何云端内容',409,'canvas_geometry_conflict');
   next[key]=to;
  }
  patched[table].set(edit.id,next);
 }
 const changes=tables.some(table=>[...patched[table]].some(([id,n])=>fields[table].some(key=>val(n,key)!==val(index[table].get(id),key))));
 if(!changes)return {state:workspace,changed:false};
 const state={...workspace};
 for(const table of tables)if(patched[table].size)state[table]=workspace[table].map(r=>patched[table].get(r.id)||r);
 return {state,changed:true};
}
