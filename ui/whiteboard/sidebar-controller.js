export function createSidebarController(runtime){
function context(){
 const revision=runtime.ctx.sidebarRevision||0,request=(runtime.ctx.sidebarRequest||0)+1;runtime.ctx.sidebarRequest=request;
 return ()=>runtime.ctx.active&&(runtime.ctx.sidebarRevision||0)===revision&&runtime.ctx.sidebarRequest===request;
}
async function showSources(){const current=context();try{const sources=await runtime.host.sources();if(!current())return;runtime.setSources(sources);runtime.setPanel('sources');runtime.setSourcePreview(null)}catch(e){if(current())runtime.setError(e.message)}}
async function refreshBinding(){
 if(!runtime.binding?.source)return;const current=context(),source=runtime.binding,selectionIds=runtime.ctx.selection;
 try{const choices=await runtime.host.sources();if(!current())return;
 const preview=await runtime.host.api(runtime.endpoint('/binding-preview'),{method:'POST',body:JSON.stringify({source:source.source})});
 if(!current()||runtime.ctx.selection!==selectionIds)return;
 runtime.setSources(choices);runtime.setSourceChoice(JSON.stringify(source.source));runtime.setSourcePreview({...preview,source:source.source,bindingId:source.id,previousDigest:source.digest});runtime.setPanel('sources');
 }catch(e){if(current()&&runtime.ctx.selection===selectionIds)runtime.setError(e.message)}
}
async function previewSource(){const current=context();try{const choice=runtime.sources.find(s=>s.key===runtime.sourceChoice);if(!choice)return;const preview=await runtime.host.api(runtime.endpoint('/binding-preview'),{method:'POST',body:JSON.stringify({source:choice.source})});if(current())runtime.setSourcePreview({...preview,source:choice.source})}catch(e){if(current())runtime.setError(e.message)}}
async function addSource(){if(!runtime.ctx.active||!runtime.sourcePreview||runtime.sourceSaving||runtime.ctx.sourceSaving||!runtime.api.current)return;const visible=context();runtime.ctx.sourceSaving=true;runtime.setSourceSaving(true);try{
  const updating=runtime.sourcePreview.bindingId,result=await runtime.host.api(runtime.endpoint(updating?'/bindings/'+updating:'/bindings'),{method:updating?'PATCH':'POST',body:JSON.stringify({id:crypto.randomUUID(),source:runtime.sourcePreview.source,snapshotDigest:runtime.sourcePreview.digest,previousDigest:runtime.sourcePreview.previousDigest,confirmed:true})});if(!runtime.ctx.active)return;
  const current=runtime.api.current.getSceneElements(),existing=current.find(e=>!e.isDeleted&&e.customData?.bindingId===result.id);
  if(existing){if(updating){const label=current.find(e=>e.type==='text'&&e.containerId===existing.id),text=result.snapshot.title+'\n'+result.snapshot.summary.slice(0,180);if(label){const generated=runtime.convertToExcalidrawElements([{type:'text',x:label.x,y:label.y,text,fontSize:label.fontSize,width:label.width}])[0];runtime.api.current.updateScene({elements:current.map(e=>e.id===label.id?{...e,text:generated.text,originalText:text,height:generated.height,version:e.version+1,versionNonce:Math.floor(Math.random()*2147483647),updated:Date.now()}:e),captureUpdate:runtime.CaptureUpdateAction.IMMEDIATELY})}}runtime.api.current.scrollToContent(existing);runtime.api.current.updateScene({appState:{selectedElementIds:{[existing.id]:true}}});const binding=await runtime.host.api(runtime.endpoint('/bindings/'+result.id));if(visible()){runtime.setBinding(binding);runtime.setSourcePreview(null);runtime.setPanel('record')}return}
  const app=runtime.api.current.getAppState(),x=(app.width/2)/app.zoom.value-app.scrollX,y=(app.height/2)/app.zoom.value-app.scrollY;
  const elements=runtime.convertToExcalidrawElements([{type:'rectangle',x,y,width:300,height:220,roughness:0,backgroundColor:'#fff9db',customData:{bindingId:result.id},label:{text:result.snapshot.title+'\n'+result.snapshot.summary.slice(0,180),fontSize:16}}]);runtime.api.current.updateScene({elements:[...current,...elements],captureUpdate:runtime.CaptureUpdateAction.IMMEDIATELY});if(visible()){runtime.setSourcePreview(null);runtime.setPanel('')}
 }catch(e){if(runtime.ctx.active)runtime.setError(e.message)}finally{runtime.ctx.sourceSaving=false;if(runtime.ctx.active)runtime.setSourceSaving(false)}}
async function showShare(){if(!runtime.ctx.active)return;runtime.setPanel('share');const current=context();try{const data=await runtime.host.api(runtime.endpoint('/members'));if(current())runtime.setMembers(data.members)}catch(e){if(current())runtime.setError(e.message)}}
async function share(event){
 event.preventDefault();if(!runtime.ctx.active||runtime.ctx.role!=='owner'||runtime.ctx.shareSaving)return;if(runtime.hasDirty()){runtime.setError('请先保存改动');return}
 const f=new FormData(event.target),revision=runtime.ctx.revision,current=context();runtime.ctx.shareSaving=true;
 try{
  if(!await runtime.host.confirm({title:'共享白板',message:'共享画布中的文字、图片与已确认的研究摘要？',confirmLabel:'确认共享'}))return;
  if(!current()||runtime.ctx.role!=='owner')return;
  if(runtime.hasDirty()||runtime.ctx.revision!==revision){runtime.setError('白板已变化，请保存后重新确认共享');return}
  await runtime.host.api(runtime.endpoint('/members'),{method:'POST',body:JSON.stringify({email:f.get('email'),role:f.get('role'),confirmed:true,revision})});if(!runtime.ctx.active)return;runtime.setShared(true);if(current()){runtime.setError('');await showShare()}
 }catch(e){if(current())runtime.setError(e.message)}finally{runtime.ctx.shareSaving=false}
}
return {showSources,refreshBinding,previewSource,addSource,showShare,share};
}
