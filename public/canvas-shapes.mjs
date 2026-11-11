/**
 * Native, unrotated shape nodes and flat shape sets in workspace schema 2.
 * Pure shared code: no DOM, storage, network, migration or implicit mutation.
 * canvasKind remains 'topic'; drawing cards and source-marked records are not
 * shapes. A shape set uses existing memberIds but is not a knowledge frame.
 */
export const CANVAS_SHAPES_CAPABILITY = 'canvas-shapes-v1';
export const CANVAS_SHAPES_HEADER = 'X-PKM-Canvas-Shapes';
export const CANVAS_SHAPE_KINDS = Object.freeze(['rectangle', 'ellipse', 'diamond']);
export const CANVAS_SHAPE_LIMITS = Object.freeze({minWidth:40,maxWidth:8000,minHeight:40,maxHeight:8000,maxPosition:1000000,maxStroke:16,maxLayer:10000,maxMembers:10000});
const SHAPE_FIELDS = ['canvasShape','canvasFill','canvasStroke','canvasStrokeWidth','canvasStrokeStyle','canvasZ'];
const TOPIC_PROTECTED = [...SHAPE_FIELDS,'canvasKind','canvasColor','canvasX','canvasY','canvasW','canvasH','parentId'];
const GROUP_PROTECTED = ['canvasGroupKind','canvasZ','memberIds','parentId','x','y','w','h'];
const own = (value,key) => Object.prototype.hasOwnProperty.call(value,key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const scope = value => value == null || value === '' ? '' : value;
const integer = (value,min,max) => Number.isSafeInteger(value) && value >= min && value <= max;
const identity = value => typeof value === 'string' && Boolean(value.trim()) && value.length <= 200;
const paint = value => value === 'none' || typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
const fail = (message,code='canvas_shapes_invalid') => {throw Object.assign(new Error(message),{status:400,code})};
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
export function isCanvasShape(topic){return record(topic) && !own(topic,'canvasSourceKind') && topic.canvasKind === 'topic' && CANVAS_SHAPE_KINDS.includes(topic.canvasShape)}
export function isCanvasShapeSet(group){return record(group) && !own(group,'canvasSourceKind') && group.canvasGroupKind === 'shape-set'}

/** Called on raw input as well as the decoded clone. Absent is not undefined. */
export function validateCanvasShapeRecords(state){
 if(!record(state))fail('图形资料库无效');
 const topics=Array.isArray(state.topics)?state.topics:[],groups=Array.isArray(state.canvasGroups)?state.canvasGroups:[];
 const topicIndex=new Map(topics.filter(record).map(topic=>[topic.id,topic]));
 const groupIds=new Map();for(const group of groups)if(record(group))groupIds.set(group.id,(groupIds.get(group.id)||0)+1);
 for(const topic of topics){
  if(!record(topic))continue;
  if(own(topic,'canvasGroupKind'))fail('图形组合标记不能用于节点');
  if(!SHAPE_FIELDS.some(key=>own(topic,key)))continue;
  if(!isCanvasShape(topic))fail('图形属性只能用于原生图形节点');
  if(!integer(topic.canvasX,-1000000,1000000)||!integer(topic.canvasY,-1000000,1000000)||!integer(topic.canvasW,40,8000)||!integer(topic.canvasH,40,8000))fail('图形位置或宽高无效');
  for(const key of ['canvasFill','canvasStroke'])if(own(topic,key)&&!paint(topic[key]))fail('图形填充或描边颜色无效');
  if(own(topic,'canvasStrokeWidth')&&(!Number.isFinite(topic.canvasStrokeWidth)||topic.canvasStrokeWidth<0||topic.canvasStrokeWidth>16))fail('图形描边粗细无效');
  if(own(topic,'canvasStrokeStyle')&&!['solid','dashed'].includes(topic.canvasStrokeStyle))fail('图形描边线型无效');
  if(own(topic,'canvasZ')&&!integer(topic.canvasZ,0,10000))fail('图形层级无效');
 }
 const owners=new Set();
 for(const group of groups){
  if(!record(group))continue;
  if(SHAPE_FIELDS.filter(key=>key!=='canvasZ').some(key=>own(group,key)))fail('图形节点属性不能用于分组');
  if(!own(group,'canvasGroupKind')){if(own(group,'canvasZ'))fail('图形层级不能用于知识分组');continue}
  if(!isCanvasShapeSet(group)||!identity(group.id)||groupIds.get(group.id)!==1||topicIndex.has(group.id))fail('形状组合标记或 ID 无效');
  if(!Array.isArray(group.memberIds)||group.memberIds.length>10000)fail('形状组合成员无效');
  if(!integer(group.x,-1000000,1000000)||!integer(group.y,-1000000,1000000)||!integer(group.w,120,8000)||!integer(group.h,100,8000))fail('形状组合范围无效');
  if(own(group,'canvasZ')&&!integer(group.canvasZ,0,10000))fail('形状组合层级无效');
  const seen=new Set();
  for(const id of group.memberIds){
   const topic=topicIndex.get(id);
   if(!identity(id)||seen.has(id)||owners.has(id)||!isCanvasShape(topic)||scope(topic.parentId)!==scope(group.parentId))fail('形状组合只能包含同层且不重复的图形');
   seen.add(id);owners.add(id);
  }
 }
 return state;
}

const sameFields=(a,b,keys)=>keys.every(key=>own(a,key)===own(b,key)&&JSON.stringify(a[key])===JSON.stringify(b[key]));
/** Protect new records from older whole-state writers, independently of CAS. */
export function assertCanvasShapesWrite(previous,candidate,{capability}={}){
 const oldTopics=new Map((previous.topics||[]).map(topic=>[topic.id,topic])),newTopics=new Map((candidate.topics||[]).map(topic=>[topic.id,topic]));
 const oldGroups=new Map((previous.canvasGroups||[]).filter(isCanvasShapeSet).map(group=>[group.id,group]));
 const newGroups=new Map((candidate.canvasGroups||[]).filter(isCanvasShapeSet).map(group=>[group.id,group]));
 if(capability===CANVAS_SHAPES_CAPABILITY){
  for(const topic of candidate.topics||[])if(isCanvasShape(topic)&&oldTopics.has(topic.id)&&!isCanvasShape(oldTopics.get(topic.id)))fail('请新建图形，不能将已有卡片改为图形');
  const oldGroupIds=new Set((previous.canvasGroups||[]).map(group=>group.id));
  for(const group of newGroups.values())if(oldGroupIds.has(group.id)&&!oldGroups.has(group.id))fail('请新建形状组合，不能改写知识分组');
  for(const id of oldGroups.keys())if((candidate.canvasGroups||[]).some(group=>group.id===id)&&!newGroups.has(id))fail('解组必须移除组合记录并保留成员');
  return candidate;
 }
 const incompatible=()=>{throw Object.assign(new Error('此页面不支持图形操作，请刷新后重试'),{status:409,code:'canvas_shapes_client_required'})};
 for(const topic of previous.topics||[])if(isCanvasShape(topic)){const next=newTopics.get(topic.id);if(!next||!isCanvasShape(next)||!sameFields(topic,next,TOPIC_PROTECTED))incompatible()}
 for(const topic of candidate.topics||[])if(isCanvasShape(topic)&&!isCanvasShape(oldTopics.get(topic.id)))incompatible();
 if(JSON.stringify((previous.topics||[]).filter(isCanvasShape).map(topic=>topic.id))!==JSON.stringify((candidate.topics||[]).filter(isCanvasShape).map(topic=>topic.id)))incompatible();
 if(oldGroups.size!==newGroups.size)incompatible();
 for(const [id,group]of oldGroups){const next=newGroups.get(id);if(!next||!sameFields(group,next,GROUP_PROTECTED))incompatible()}
 return candidate;
}

export function canvasShapeStyle(topic){
 return {fill:topic.canvasFill??(topic.canvasColor||'#FFFFFF'),stroke:topic.canvasStroke??'#64748B',strokeWidth:topic.canvasStrokeWidth??1.5,strokeStyle:topic.canvasStrokeStyle??'solid'};
}
export function canvasShapeBox(topic){return {x:topic.canvasX,y:topic.canvasY,w:topic.canvasW,h:topic.canvasH}}
export function canvasShapeBounds(boxes){
 let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;
 for(const box of boxes){if(!box||![box.x,box.y,box.w,box.h].every(Number.isFinite)||box.w<=0||box.h<=0)fail('图形边界无效');x=Math.min(x,box.x);y=Math.min(y,box.y);right=Math.max(right,box.x+box.w);bottom=Math.max(bottom,box.y+box.h)}
 return Number.isFinite(x)?{x,y,w:right-x,h:bottom-y}:null;
}
/** Offset is measured along the selected side; endpoint stays on the contour. */
export function canvasShapeAnchor(kind,box,side,offset=0){
 const horizontal=side==='left'||side==='right';
 if(!['left','right','top','bottom'].includes(side)||!CANVAS_SHAPE_KINDS.includes(kind))fail('图形连接位置无效');
 const rx=box.w/2,ry=box.h/2,cx=box.x+rx,cy=box.y+ry;
 const delta=clamp(Number.isFinite(offset)?offset:0,-(horizontal?box.h:box.w)*.3,(horizontal?box.h:box.w)*.3);
 const ratio=delta/(horizontal?ry:rx);
 const factor=kind==='ellipse'?Math.sqrt(Math.max(0,1-ratio*ratio)):kind==='diamond'?1-Math.abs(ratio):1;
 return horizontal?[cx+(side==='left'?-rx:rx)*factor,cy+delta]:[cx+delta,cy+(side==='top'?-ry:ry)*factor];
}
/** Interior selection is geometric even when the fill is 'none'. */
export function canvasShapeContains(kind,box,point){
 if(!CANVAS_SHAPE_KINDS.includes(kind)||box.w<=0||box.h<=0)return false;
 const x=Math.abs((point.x-box.x-box.w/2)/(box.w/2)),y=Math.abs((point.y-box.y-box.h/2)/(box.h/2));
 return kind==='ellipse'?x*x+y*y<=1:kind==='diamond'?x+y<=1:x<=1&&y<=1;
}
/** Southeast handle only in this phase; no rotation, shear or group scaling. */
export function canvasShapeResize(box,dx,dy){
 if(!Number.isFinite(dx)||!Number.isFinite(dy))fail('图形尺寸变化无效');
 return {...box,w:Math.round(clamp(box.w+dx,40,8000)),h:Math.round(clamp(box.h+dy,40,8000))};
}

function checked(state){validateCanvasShapeRecords(state);if(!Array.isArray(state.topics)||!Array.isArray(state.edges))fail('图形资料库结构无效');return state}
function getScopeTopics(state,parentId){return state.topics.filter(topic=>isCanvasShape(topic)&&scope(topic.parentId)===scope(parentId))}
function selectedShapes(state,ids,parentId){
 const selected=new Set(ids),found=getScopeTopics(state,parentId).filter(topic=>selected.has(topic.id));
 if(!selected.size||found.length!==selected.size)fail('请选择当前画布中的图形');
 return found;
}
function cloneRecords(state){return {...state,topics:state.topics.slice(),canvasGroups:(state.canvasGroups||[]).slice()}}
function patchTopics(state,updates){state.topics=state.topics.map(topic=>updates.has(topic.id)?{...topic,...updates.get(topic.id)}:topic)}
function patchGroups(state,updates){state.canvasGroups=state.canvasGroups.map(group=>updates.has(group.id)?{...group,...updates.get(group.id)}:group)}
const byLayer=(a,b)=>(a.canvasZ??a.index)-(b.canvasZ??b.index)||a.index-b.index||(a.id<b.id?-1:a.id>b.id?1:0);

/** Back-to-front units. Arrays are view models; never persist or reorder topics. */
export function canvasShapePaintUnits(state,parentId=''){
 const shapes=getScopeTopics(state,parentId),index=new Map(shapes.map((topic,i)=>[topic.id,i])),byId=new Map(shapes.map(topic=>[topic.id,topic])),owners=new Set(),units=[];
 for(const group of state.canvasGroups||[]){
  if(!isCanvasShapeSet(group)||scope(group.parentId)!==scope(parentId))continue;
  const members=group.memberIds.map(id=>byId.get(id)).filter(Boolean).map(topic=>({topic,id:topic.id,index:index.get(topic.id),canvasZ:topic.canvasZ})).sort(byLayer).map(item=>item.topic);
  if(!members.length)continue;
  for(const topic of members)owners.add(topic.id);
  units.push({id:group.id,group,topics:members,index:Math.max(...members.map(topic=>index.get(topic.id))),canvasZ:group.canvasZ});
 }
 for(const topic of shapes)if(!owners.has(topic.id))units.push({id:topic.id,group:null,topics:[topic],index:index.get(topic.id),canvasZ:topic.canvasZ});
 return units.sort(byLayer);
}
function writeUnitOrder(next,units){
 const topicUpdates=new Map(),groupUpdates=new Map();
 units.forEach((unit,index)=>{const updates=unit.group?groupUpdates:topicUpdates;updates.set(unit.id,{canvasZ:index})});
 patchTopics(next,topicUpdates);patchGroups(next,groupUpdates);return next;
}
/** Expand only shape sets. Existing knowledge groups retain their own semantics. */
export function expandCanvasShapeSelection(state,ids,parentId=''){
 const selected=new Set(ids);
 for(const unit of canvasShapePaintUnits(state,parentId))if(unit.group&&unit.topics.some(topic=>selected.has(topic.id)))for(const topic of unit.topics)selected.add(topic.id);
 return [...selected];
}
export function reorderCanvasShapes(state,ids,command,parentId=''){
 checked(state);if(!['front','back','forward','backward'].includes(command))fail('图形层级操作无效');
 const chosen=new Set(selectedShapes(state,ids,parentId).map(topic=>topic.id)),units=canvasShapePaintUnits(state,parentId),selected=unit=>unit.topics.some(topic=>chosen.has(topic.id));
 let nextOrder=units.slice();
 if(command==='front')nextOrder=[...units.filter(unit=>!selected(unit)),...units.filter(selected)];
 else if(command==='back')nextOrder=[...units.filter(selected),...units.filter(unit=>!selected(unit))];
 else if(command==='forward'){for(let i=nextOrder.length-2;i>=0;i--)if(selected(nextOrder[i])&&!selected(nextOrder[i+1]))[nextOrder[i],nextOrder[i+1]]=[nextOrder[i+1],nextOrder[i]]}
 else for(let i=1;i<nextOrder.length;i++)if(selected(nextOrder[i])&&!selected(nextOrder[i-1]))[nextOrder[i],nextOrder[i-1]]=[nextOrder[i-1],nextOrder[i]];
 if(nextOrder.every((unit,index)=>unit===units[index]))return state;
 return writeUnitOrder(cloneRecords(state),nextOrder);
}
/** The caller reserves the ID in its existing draft until the normal save commits. */
export function createCanvasShape(state,{id,kind='rectangle',title,x=80,y=80,width=240,height=140,parentId='',note=''}={}){
 checked(state);
 if(!identity(id)||state.topics.some(topic=>topic.id===id)||(state.canvasGroups||[]).some(group=>group.id===id))fail('图形 ID 无效或已占用');
 if(!CANVAS_SHAPE_KINDS.includes(kind)||typeof title!=='string'||!title.trim()||title.length>300)fail('图形类型或标签无效');
 if(typeof note!=='string'||note.length>100000)fail('图形备注无效');
 if(scope(parentId)&&!state.topics.some(topic=>topic.id===scope(parentId)))fail('上级画布不存在');
 const topic={id,title:title.trim(),field:'',level:0,note,question:'',parentId:scope(parentId)||null,canvasKind:'topic',canvasShape:kind,canvasX:x,canvasY:y,canvasW:width,canvasH:height};
 const next=cloneRecords(state),units=canvasShapePaintUnits(state,parentId);next.topics.push(topic);
 writeUnitOrder(next,[...units,{id,group:null,topics:[topic]}]);validateCanvasShapeRecords(next);return next;
}
export function createCanvasShapeSet(state,{id,memberIds,parentId='',title='形状组合'}={}){
 checked(state);if(!identity(id)||state.topics.some(topic=>topic.id===id)||(state.canvasGroups||[]).some(group=>group.id===id))fail('形状组合 ID 无效或已占用');
 if(typeof title!=='string'||!title.trim()||title.length>300)fail('形状组合名称无效');
 if(!Array.isArray(memberIds)||memberIds.length<2||memberIds.length>10000||new Set(memberIds).size!==memberIds.length)fail('请至少选择两个未组合的图形');
 const members=selectedShapes(state,memberIds,parentId),chosen=new Set(memberIds);
 if((state.canvasGroups||[]).some(group=>Array.isArray(group.memberIds)&&group.memberIds.some(id=>chosen.has(id))))fail('所选图形已有分组，请先解组或移出原知识分组');
 const bounds=canvasShapeBounds(members.map(canvasShapeBox));
 if(bounds.w>8000||bounds.h>8000)fail('组合范围超过尺寸上限');
 const padX=Math.floor(Math.min(12,(8000-bounds.w)/2)),padY=Math.floor(Math.min(12,(8000-bounds.h)/2));
 const frame={x:Math.max(-1000000,bounds.x-padX),y:Math.max(-1000000,bounds.y-padY),w:Math.max(120,bounds.w+padX*2),h:Math.max(100,bounds.h+padY*2)};
 const group={id,title:title.trim(),parentId:scope(parentId),...frame,memberIds:members.map(topic=>topic.id),canvasGroupKind:'shape-set'};
 const units=canvasShapePaintUnits(state,parentId),last=units.reduce((found,unit,index)=>chosen.has(unit.id)?index:found,-1),nextOrder=[];
 for(let i=0;i<units.length;i++){if(!chosen.has(units[i].id))nextOrder.push(units[i]);if(i===last)nextOrder.push({id,group,topics:members})}
 const next=cloneRecords(state);next.canvasGroups.push(group);return writeUnitOrder(next,nextOrder);
}
export function ungroupCanvasShapeSet(state,id,parentId=''){
 checked(state);const matches=(state.canvasGroups||[]).filter(group=>group.id===id);
 if(matches.length!==1||!isCanvasShapeSet(matches[0])||scope(matches[0].parentId)!==scope(parentId))fail('形状组合不存在或不在当前画布');
 const units=canvasShapePaintUnits(state,parentId),nextOrder=units.flatMap(unit=>unit.id===id?unit.topics.map(topic=>({id:topic.id,group:null,topics:[topic]})):[unit]);
 const next=cloneRecords(state);next.canvasGroups=next.canvasGroups.filter(group=>group.id!==id);return writeUnitOrder(next,nextOrder);
}
/** Translation clamps the whole selection once, preserving all relative offsets. */
export function moveCanvasShapes(state,ids,dx,dy,parentId=''){
 checked(state);if(!Number.isFinite(dx)||!Number.isFinite(dy))fail('图形移动距离无效');
 const members=selectedShapes(state,expandCanvasShapeSelection(state,ids,parentId),parentId),chosen=new Set(members.map(topic=>topic.id));
 const groups=(state.canvasGroups||[]).filter(group=>isCanvasShapeSet(group)&&scope(group.parentId)===scope(parentId)&&group.memberIds.some(id=>chosen.has(id)));
 const starts=[...members.map(canvasShapeBox),...groups];let minX=-Infinity,maxX=Infinity,minY=-Infinity,maxY=Infinity;
 for(const box of starts){minX=Math.max(minX,-1000000-box.x);maxX=Math.min(maxX,1000000-box.x);minY=Math.max(minY,-1000000-box.y);maxY=Math.min(maxY,1000000-box.y)}
 dx=Math.round(clamp(dx,minX,maxX));dy=Math.round(clamp(dy,minY,maxY));if(!dx&&!dy)return state;
 const next=cloneRecords(state);patchTopics(next,new Map(members.map(topic=>[topic.id,{canvasX:topic.canvasX+dx,canvasY:topic.canvasY+dy}])));patchGroups(next,new Map(groups.map(group=>[group.id,{x:group.x+dx,y:group.y+dy}])));return next;
}
/** Restrict this command to ungrouped shapes until group-local editing exists. */
export function resizeCanvasShape(state,id,width,height,parentId=''){
 checked(state);const [topic]=selectedShapes(state,[id],parentId);
 if((state.canvasGroups||[]).some(group=>isCanvasShapeSet(group)&&group.memberIds.includes(id)))fail('请先解组，再调整单个图形大小');
 if(!integer(width,40,8000)||!integer(height,40,8000))fail('图形宽高超出范围');
 if(topic.canvasW===width&&topic.canvasH===height)return state;
 const next=cloneRecords(state);patchTopics(next,new Map([[id,{canvasW:width,canvasH:height}]]));return next;
}
export function styleCanvasShapes(state,ids,style,parentId=''){
 checked(state);if(!record(style)||Object.keys(style).some(key=>!['canvasFill','canvasStroke','canvasStrokeWidth','canvasStrokeStyle'].includes(key)))fail('图形样式字段无效');
 const members=selectedShapes(state,expandCanvasShapeSelection(state,ids,parentId),parentId),next=cloneRecords(state);
 patchTopics(next,new Map(members.map(topic=>[topic.id,{...style}])));validateCanvasShapeRecords(next);return next;
}
