export function createProjectCanvas(host,ports){
function projectPinEditor(t,q,r){
 host.whiteboardTarget=null;host.whiteboardPendingSource={kind:'project',projectId:t.id,...(r?{recordId:r.id}:{questionId:q.id})};host.route.view='map';host.canvasOpen('');
}
function openProjectReference(node){const r=host.projectModel.resolveProjectReference(host.workspace.data,node);if(!r||r.missing){host.notify(r?.label||'引用不可用');return}host.openProject(r.topic.id);host.projectTab='questions';host.render();setTimeout(()=>document.getElementById('project-question-'+r.questionId)?.scrollIntoView({block:'start'}),80)}
function projectCanvasPreview(node){const r=host.projectModel.resolveProjectReference(host.workspace.data,node),box=host.el('div','project-canvas-reference');box.append(host.el('span','pill','研究项目引用'),host.el('p','',r?.label||'引用不可用'));if(r&&!r.missing){box.append(host.el('small','hint',r.topic.title),host.btn('打开原研究记录',event=>{event.stopPropagation();openProjectReference(node)},'text-btn'));if(r.target.status)box.append(host.el('span','pill',r.target.status))}else box.append(host.el('small','hint','保留位置与连接，可删除此引用。'));return box}
function renderProjectCanvas(parent,t){
 parent.append(host.el('p','hint','将研究问题或记录加入白板，核对后共享摘要。'));
 for(const q of host.projectData(t).questions){const row=host.el('article','panel');row.append(host.el('h3','',q.text),host.btn('添加到白板',()=>projectPinEditor(t,q),'outline'));parent.append(row)}
 const section=host.block(parent,'已关联白板'),message=host.el('p','hint','正在读取关联…');section.append(message);const owner=host.session.user?.id,epoch=host.session.epoch;
 const current=()=>section.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch;
 const load=async()=>{try{const result=await host.api('/api/canvases/research-links?projectId='+encodeURIComponent(t.id));if(!current())return;message.remove();const grouped=new Map();for(const link of result.links){if(!grouped.has(link.boardId))grouped.set(link.boardId,{...link,count:0});grouped.get(link.boardId).count++}for(const link of grouped.values()){const row=host.el('article','project-record');row.append(host.btn(link.title,()=>{host.whiteboardTarget=link.boardId;host.route.view='map';host.canvasOpen('')},'text-btn'),host.el('span','hint',link.count+' 条研究记录'));section.append(row)}if(!grouped.size)section.append(host.el('p','hint','尚未关联白板。'))}catch(error){if(current()){message.textContent=error.message;section.append(host.btn('重试',()=>{section.querySelectorAll('button').forEach(b=>b.remove());void load()},'text-btn'))}}};return load();
}
function projectCanvasSignature(node){const r=host.projectModel?.resolveProjectReference(host.workspace.data,node);return r?[r.label,r.topic?.title,r.target?.status,r.missing]:null}
return {projectPinEditor,openProjectReference,projectCanvasPreview,renderProjectCanvas,projectCanvasSignature};
}
