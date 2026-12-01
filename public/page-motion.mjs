/* View-only animation. Application state is committed once; animation has no write path. */
export function createPageMotion(doc, {reduced=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches, prepare=()=>{}, finish=()=>{}}={}){
 let pending=null;
 function end(task){
  if(pending!==task)return;
  pending=null;finish();delete doc.documentElement.dataset.knPageMotion;
 }
 return function renderPage(update,{animate=false,kind='section'}={}){
  const old=pending;
  if(old){
   // skipTransition does not cancel its callback: guard it explicitly.
   old.stale=true;old.transition?.skipTransition?.();end(old);
  }
  if(old||!animate||reduced()||doc.visibilityState==='hidden'||typeof doc.startViewTransition!=='function')return update();
  const task={stale:false,applied:false};pending=task;
  const root=doc.documentElement;
  root.dataset.knPageMotion=kind;
  try{
   prepare(kind);
   task.transition=doc.startViewTransition(()=>{
    if(task.stale||task.applied)return;
    task.applied=true;update();prepare(kind);
   });
  }catch(error){
   end(task);
   if(!task.applied)return update();
   throw error;
  }
  // Browser may reject ready for a skipped snapshot; the update must still run.
  task.transition.ready?.catch(()=>{});
  task.transition.updateCallbackDone?.catch(error=>{console.error('KnowHow page update failed',error)});
  task.transition.finished?.then(()=>end(task),()=>end(task));
 };
}
export function markVisibleCards(container,width,height,max=12){
 if(!container)return [];
 const vp=container.querySelector('.canvas-viewport');
 if(!vp)return [];
 const bound=vp.getBoundingClientRect(), top=Math.max(0,bound.top),left=Math.max(0,bound.left),
  bottom=Math.min(height,bound.bottom),right=Math.min(width,bound.right), seen=new Set(), marked=[];
 const token=id=>Array.from(id,c=>c.codePointAt(0).toString(16)).join('_');
 // Very large canvases still transition as a single surface; avoid walking thousands of boxes.
 const cards=container.querySelectorAll('.canvas-node[data-topic]');
 if(cards.length>250)return [];
 for(const item of cards){
  const key=item.dataset.topic;if(!key||key.length>180||seen.has(key))continue;
  const r=item.getBoundingClientRect();
  if(r.right<=left||r.left>=right||r.top>=bottom||r.bottom<=top||r.width<24||r.height<24)continue;
  seen.add(key);const prior=item.style.viewTransitionName;
  item.style.viewTransitionName='kh-card-'+token(key);marked.push([item,prior]);
  if(marked.length>=max)break;
 }
 return marked;
}
