// Browser-only React island. The host retains authentication and private originals.
let whiteboardPendingSource=null,whiteboardForceHome=false;
function whiteboardSources(){
 const result=[],add=(source,label)=>result.push({source,key:JSON.stringify(source),label});
 for(const i of liveItems())add({kind:'item',id:i.id},'文献 · '+i.title);
 for(const n of state.notes||[])add({kind:'note',id:n.id},'笔记 · '+noteTitle(n.body));
 for(const t of state.topics){if(t.project){for(const q of projectData(t).questions)add({kind:'project',projectId:t.id,questionId:q.id},t.title+' · '+q.text);for(const r of projectData(t).records)add({kind:'project',projectId:t.id,recordId:r.id},projectKinds[r.kind]+' · '+r.text)}else if(!t.projectRef)add({kind:'topic',id:t.id},'原节点 · '+t.title)}
 return result;
}
function whiteboardSourceValue(s){if(s.kind==='project'){const t=state.topics.find(t=>t.id===s.projectId);return s.recordId?t?.project?.records.find(r=>r.id===s.recordId):t?.project?.questions.find(q=>q.id===s.questionId)}return (s.kind==='note'?state.notes:s.kind==='item'?state.items:state.topics)?.find(r=>r.id===s.id)}
function whiteboardOpenSource(s){if(s.kind==='project'){openProject(s.projectId);return}if(s.kind==='note'||s.kind==='item'){openProjectSource({kind:s.kind,sourceId:s.id});return}const t=whiteboardSourceValue(s);if(!t)return notify('原记录已移除',true);openEditor('原节点内容',async f=>{const next=clone(state),n=next.topics.find(n=>n.id===s.id);if(!n)return;n.title=f.get('title');n.note=f.get('note');if(await mutate(next,'原记录已保存'))$('#editor').close()});field('title','标题',t.title);field('note','内容',t.note||t.question||'','textarea',true)}
async function whiteboardReviewRelation(elements,selected,board){
 try{const chosen=elements.filter(e=>selected[e.id]&&e.customData?.bindingId);if(chosen.length!==2)throw Error('请框选一条证据卡片和一条结论卡片，再确认关系');const bindings=await Promise.all(chosen.map(e=>api('/api/canvases/'+board+'/bindings/'+e.customData.bindingId)));const sources=bindings.map(b=>b.source);if(sources.some(s=>s?.kind!=='project')||sources[0].projectId!==sources[1].projectId)throw Error('请选择同一研究项目的证据与结论');const records=sources.map(whiteboardSourceValue),evidence=records.find(r=>r?.kind==='evidence'),claim=records.find(r=>r?.kind==='claim');if(!evidence||!claim||evidence.questionId!==claim.questionId)throw Error('请选择同一研究问题的证据与结论');const t=state.topics.find(t=>t.id===sources[0].projectId),q=projectData(t).questions.find(q=>q.id===evidence.questionId);projectRecordEditor(t,q,'evidence',evidence);notify('请在表单中核对支持／反对立场及引用来源后保存。普通画布连线不会修改研究关系。')
 }catch(e){notify(e.message,true)}
}
function map(p){
 const owner=sessionUser?.id,epoch=sessionEpoch,scope=canvasParent||'',pendingSource=whiteboardPendingSource,showList=whiteboardForceHome;whiteboardPendingSource=null;whiteboardForceHome=false;let active=true,unmount;
 const matches=()=>active&&view==='map'&&scope===(canvasParent||'')&&owner===sessionUser?.id&&epoch===sessionEpoch;
 const runtime={matches,reconcile:node=>node===p&&matches(),ready:()=>matches()&&!sessionExpired};canvasRuntime=runtime;
 canvasDispose=()=>{if(!active)return;active=false;unmount?.();if(canvasRuntime===runtime){canvasRuntime=null;canvasDispose=null}};
 p.textContent='正在载入研究白板…';
 const css='__WHITEBOARD_CSS__';if(!document.querySelector('link[data-whiteboard]')){const link=document.createElement('link');link.rel='stylesheet';link.href=css;link.dataset.whiteboard='true';document.head.append(link)}
 window.EXCALIDRAW_ASSET_PATH='/whiteboard/';
 import('__WHITEBOARD_JS__').then(module=>{if(!matches())return;p.replaceChildren();unmount=module.mountWhiteboard(p,{owner,scope,pendingSource,showList,toggleNavigation:()=>$('#menuToggle')?.click(),scopeTitle:state.topics.find(t=>t.id===scope)?.title||'知识画布',api:async(path,options)=>{if(!matches()||sessionExpired)throw Object.assign(Error('账号或页面已变化'),{status:401});const result=await api(path,options);if(path==='/api/canvases'&&options?.method==='POST'){const current=await api('/api/state');if(matches()){state=current.state;revision=current.revision}}return result},sources:whiteboardSources,openSource:whiteboardOpenSource,renderSource:(node,source)=>{const value=whiteboardSourceValue(source);if(value?.body){node.replaceChildren(canvasMarkdownPreview(value.body));return}node.style.whiteSpace='pre-wrap';node.style.overflowWrap='anywhere';node.textContent=value?(value.body||[value.title,value.text,value.note,value.abstract,value.question,...(value.sources||[]).map(s=>[s.title,s.quote,s.url].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n')):'原记录已移除'},openScope:scope=>canvasOpen(scope),reviewRelation:whiteboardReviewRelation})}).catch(e=>{if(matches())p.textContent='白板载入失败：'+e.message});
}
