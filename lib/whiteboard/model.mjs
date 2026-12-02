// Excalidraw 0.18.1 reconciliation rule (MIT, Excalidraw contributors):
// larger version wins; equal versions choose the smaller versionNonce.
// UI uses the upstream reconciler; this DOM-free server counterpart accepts deltas.
export const LIMITS={elements:10000,sceneBytes:1800000,assetBytes:20*1024*1024,boardAssetBytes:100*1024*1024};
export const fail=(message,status=400,code='whiteboard_invalid')=>{throw Object.assign(new Error(message),{status,code})};
export const isId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,150}$/.test(v);
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=10000000;
const types=new Set(['rectangle','diamond','ellipse','line','arrow','freedraw','text','image','frame']);
const fields=new Set(('id name type x y width height angle strokeColor backgroundColor fillStyle strokeWidth strokeStyle roughness opacity groupIds frameId index roundness seed version versionNonce isDeleted boundElements updated link locked customData points lastCommittedPoint startBinding endBinding startArrowhead endArrowhead elbowed fixedSegments startIsSpecial endIsSpecial simulatePressure pressures text fontSize fontFamily textAlign verticalAlign containerId originalText autoResize lineHeight fileId status scale crop').split(' '));
export function sanitizeElements(input){
 if(!Array.isArray(input)||input.length>LIMITS.elements)fail('画布元素数量超出限制');const seen=new Set();
 return input.map(raw=>{
  if(!object(raw)||!isId(raw.id)||seen.has(raw.id)||!types.has(raw.type))fail('画布元素类型或标识无效');seen.add(raw.id);
  for(const k of ['x','y','width','height','angle'])if(!finite(raw[k]))fail('画布位置或尺寸无效');
  if(raw.width<0||raw.height<0||!Number.isSafeInteger(raw.version)||raw.version<1||!Number.isSafeInteger(raw.versionNonce)||raw.versionNonce<0||typeof raw.isDeleted!=='boolean')fail('画布元素版本无效');
  for(const k of ['text','originalText'])if(raw[k]!==undefined&&(typeof raw[k]!=='string'||raw[k].length>100000))fail('画布文字过长');
  if(raw.points!==undefined&&(!Array.isArray(raw.points)||raw.points.length>20000||raw.points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(finite))))fail('绘制路径无效');
  if(raw.groupIds!==undefined&&(!Array.isArray(raw.groupIds)||raw.groupIds.length>50||raw.groupIds.some(id=>!isId(id))))fail('画布分组无效');
  for(const k of ['frameId','containerId','fileId'])if(raw[k]!=null&&!isId(raw[k]))fail('画布引用无效');
  if(raw.boundElements!=null&&(!Array.isArray(raw.boundElements)||raw.boundElements.length>1000||raw.boundElements.some(b=>!object(b)||!isId(b.id)||!['text','arrow'].includes(b.type))))fail('元素绑定无效');
  for(const k of ['startBinding','endBinding'])if(raw[k]!=null&&(!object(raw[k])||!isId(raw[k].elementId)))fail('连线绑定无效');
  const e=Object.fromEntries(Object.entries(raw).filter(([k])=>fields.has(k)));delete e.customData;
  if(raw.customData?.bindingId){if(!isId(raw.customData.bindingId))fail('研究关联标识无效');e.customData={bindingId:raw.customData.bindingId}}
  if(e.link){try{const u=new URL(e.link);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)delete e.link}catch{delete e.link}}
  if(e.index!=null&&(typeof e.index!=='string'||e.index.length>100))fail('元素层级无效');
  if(new TextEncoder().encode(JSON.stringify(e)).byteLength>300000)fail('单个画布对象过大');return e;
 });
}
export function mergeElements(local,remote){
 const map=new Map(local.map(e=>[e.id,e]));
 for(const e of remote){const old=map.get(e.id);if(!old||e.version>old.version||(e.version===old.version&&e.versionNonce<old.versionNonce))map.set(e.id,e)}
 return [...map.values()].sort((a,b)=>a.index&&b.index&&a.index!==b.index?(a.index<b.index?-1:1):0);
}
export function cleanAppState(raw={}){return {viewBackgroundColor:typeof raw.viewBackgroundColor==='string'&&/^#[\da-f]{3,8}$/i.test(raw.viewBackgroundColor)?raw.viewBackgroundColor:'#ffffff'}}
export function validateScene(scene){const clean={elements:sanitizeElements(scene.elements),appState:cleanAppState(scene.appState)};if(new TextEncoder().encode(JSON.stringify(clean)).byteLength>LIMITS.sceneBytes)fail('画布内容超过容量，请拆分为多个画布');return clean}
export async function digest(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value))))].map(b=>b.toString(16).padStart(2,'0')).join('')}
export function plainExport(elements){return elements.map(e=>{const copy={...e};delete copy.customData;return copy})}
export function sourceSnapshot(state,source){
 if(!object(source))fail('研究来源无效');let title='',body='',kind=source.kind;
 if(kind==='topic'){const t=state.topics.find(t=>t.id===source.id);if(!t)fail('原节点已移除',404);title=t.title;body=t.note||t.question||''}
 else if(kind==='note'){const n=state.notes?.find(n=>n.id===source.id);if(!n)fail('原笔记已移除',404);title=n.body.split('\n').find(Boolean)||'笔记';body=n.body}
 else if(kind==='item'){const i=state.items.find(i=>i.id===source.id&&!i.deletedAt);if(!i)fail('原文献已移除',404);title=i.title;body=[i.authors,i.abstract,i.url].filter(Boolean).join('\n\n')}
 else if(kind==='project'){const t=state.topics.find(t=>t.id===source.projectId),r=source.recordId?t?.project?.records?.find(r=>r.id===source.recordId):t?.project?.questions?.find(q=>q.id===source.questionId);if(!r)fail('原研究记录已移除',404);title=r.text;body=[r.text,r.status,...(r.sources||[]).map(s=>[s.title,s.locator,s.quote,s.url].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n')}
 else fail('不支持的研究来源');return {kind,title:title.slice(0,300),summary:body.slice(0,1500),capturedAt:new Date().toISOString()};
}
export function migrateLegacy(state,scope=''){
 const nodes=state.topics.filter(t=>(t.parentId||'')===scope),ids=new Set(nodes.map(n=>n.id)),mapped=new Map(nodes.map((n,i)=>[n.id,'legacy-node-'+i])),elements=[],bindings=[],warnings=[];
 const base=(id,type,x,y,width,height,rest={})=>({id,type,x,y,width,height,angle:0,strokeColor:'#1e1e1e',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:0,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,isDeleted:false,boundElements:null,updated:1,link:null,locked:false,...rest});
 for(const [i,n]of nodes.entries()){
  const x=n.canvasX??(i%4)*320,y=n.canvasY??Math.floor(i/4)*280,w=n.canvasW||260,h=n.canvasH||200;
  const nodeId=mapped.get(n.id),shape=n.canvasShape||'rectangle',textId='label-'+nodeId,bindingId=crypto.randomUUID();
  const source=n.projectRef?{kind:'project',projectId:n.projectRef.projectId,...(n.projectRef.kind==='question'?{questionId:n.projectRef.targetId}:{recordId:n.projectRef.targetId})}:n.canvasNoteId?{kind:'note',id:n.canvasNoteId}:{kind:'topic',id:n.id};
  let snapshot;try{snapshot=sourceSnapshot(state,source)}catch{snapshot={kind:source.kind,title:n.title||'原记录不可用',summary:'原记录已移除',capturedAt:new Date().toISOString()}}
  if(n.canvasKind==='canvas'||state.topics.some(c=>c.parentId===n.id))snapshot.summary='子画布：'+snapshot.title;
  const summary=[snapshot.title,snapshot.summary.slice(0,180)].filter(Boolean).join('\n');bindings.push({id:bindingId,source:{...source,...(state.topics.some(c=>c.parentId===n.id)||n.canvasKind==='canvas'?{childScope:n.id}:{})},snapshot});
  elements.push(base(nodeId,shape,x,y,w,h,{backgroundColor:n.canvasFill||n.canvasColor||'#ffffff',strokeColor:n.canvasStroke||'#1e1e1e',strokeWidth:n.canvasStrokeWidth||1,strokeStyle:n.canvasStrokeStyle||'solid',customData:{bindingId},boundElements:[{id:textId,type:'text'}]}));
  elements.push(base(textId,'text',x+12,y+12,Math.max(20,w-24),Math.max(20,Math.min(h-24,140)),{text:summary,originalText:summary,fontSize:16,fontFamily:2,textAlign:'left',verticalAlign:'middle',containerId:nodeId,autoResize:true,lineHeight:1.25}));
  if(n.canvasSourceKind||n.canvasShape||n.note?.length>180)warnings.push({id:n.id,message:'完整内容与来源属性保留在原记录及迁移备份，画布显示摘要。'});
 }
 for(const [edgeIndex,e] of state.edges.filter(e=>ids.has(e.from)&&ids.has(e.to)).entries()){const edgeId='legacy-edge-'+edgeIndex,from=mapped.get(e.from),to=mapped.get(e.to),a=elements.find(n=>n.id===from),b=elements.find(n=>n.id===to),x=a.x+a.width/2,y=a.y+a.height/2,dx=b.x+b.width/2-x,dy=b.y+b.height/2-y;elements.push(base(edgeId,'arrow',x,y,Math.abs(dx),Math.abs(dy),{points:[[0,0],[dx,dy]],startBinding:{elementId:from,focus:0,gap:4},endBinding:{elementId:to,focus:0,gap:4},startArrowhead:e.canvasFromEnd==='arrow'?'arrow':null,endArrowhead:e.canvasToEnd==='none'?null:'arrow'}));a.boundElements.push({id:edgeId,type:'arrow'});b.boundElements.push({id:edgeId,type:'arrow'});const label=e.canvasLabel||e.label||e.relation;if(label){const textId='edge-label-'+edgeId;elements.at(-1).boundElements=[{id:textId,type:'text'}];elements.push(base(textId,'text',x+dx/2,y+dy/2,100,25,{text:label,originalText:label,fontSize:14,fontFamily:2,textAlign:'center',verticalAlign:'middle',containerId:edgeId,autoResize:true,lineHeight:1.25}))}}
 for(const [groupIndex,g] of (state.canvasGroups||[]).filter(g=>(g.parentId||'')===scope).entries()){const groupId='legacy-group-'+groupIndex;
  const members=g.memberIds?.filter(id=>ids.has(id)).map(id=>mapped.get(id))||[];
  if(members.length){for(const e of elements)if(members.includes(e.id)||members.includes(e.containerId))e.groupIds.push(groupId)}
  else {elements.push(base(groupId,'frame',g.x||0,g.y||0,g.w||300,g.h||200,{name:g.title}));warnings.push({id:g.id,message:'旧范围框未推断成员，按可视框架保留。'})}
 }
 return {scene:validateScene({elements,appState:{}}),bindings,warnings};
}
