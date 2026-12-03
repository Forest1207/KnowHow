export function createWhiteboardSources(host){
let requestSequence=0;
function sourceContext(){
 const sequence=++requestSequence,runtime=host.canvasRuntime,owner=host.session.user?.id,epoch=host.session.epoch;
 return ()=>sequence===requestSequence&&runtime===host.canvasRuntime&&host.route.view==='map'&&!host.session.expired&&owner===host.session.user?.id&&epoch===host.session.epoch;
}
function whiteboardSources(){
 const result=[],add=(source,label)=>result.push({source,key:JSON.stringify(source),label});
 for(const i of host.liveItems())add({kind:'item',id:i.id},'文献 · '+i.title);
 for(const n of host.workspace.data.notes||[])add({kind:'note',id:n.id},'笔记 · '+host.noteTitle(n.body));
 for(const t of host.workspace.data.topics){if(t.project){for(const q of host.projectData(t).questions)add({kind:'project',projectId:t.id,questionId:q.id},t.title+' · '+q.text);for(const r of host.projectData(t).records)add({kind:'project',projectId:t.id,recordId:r.id},host.projectKinds[r.kind]+' · '+r.text)}else if(!t.projectRef)add({kind:'topic',id:t.id},'原节点 · '+t.title)}
 return result;
}
function whiteboardSourceValue(s){if(s.kind==='project'){const t=host.workspace.data.topics.find(t=>t.id===s.projectId);return s.recordId?t?.project?.records.find(r=>r.id===s.recordId):t?.project?.questions.find(q=>q.id===s.questionId)}return (s.kind==='note'?host.workspace.data.notes:s.kind==='item'?host.workspace.data.items:host.workspace.data.topics)?.find(r=>r.id===s.id)}
async function whiteboardOpenSource(s,boardId){const current=sourceContext();if(!current())return;try{const latest=await host.api('/api/state');if(!current())return;if(host.workspaceResponseCanAdvance(latest)){host.workspace.data=latest.state;host.workspace.revision=latest.revision}}catch(error){if(current())host.notify(error.message,true);return}if(boardId)host.whiteboardTarget=boardId;if(s.kind==='project'){const t=host.workspace.data.topics.find(t=>t.id===s.projectId);if(!t)return host.notify('原项目已移除',true);const qid=s.questionId||host.projectData(t).records.find(r=>r.id===s.recordId)?.questionId;host.openProject(s.projectId);host.projectTab='questions';host.render();document.getElementById('project-question-'+qid)?.scrollIntoView({block:'start'});return}if(s.kind==='note'||s.kind==='item'){host.openProjectSource({kind:s.kind,sourceId:s.id});return}const t=whiteboardSourceValue(s);if(!t)return host.notify('原记录已移除',true);host.openEditor('原节点内容',async f=>{const next=host.clone(host.workspace.data),n=next.topics.find(n=>n.id===s.id);if(!n)return;n.title=f.get('title');n.note=f.get('note');if(await host.mutate(next,'原记录已保存'))host.$('#editor').close()});host.field('title','标题',t.title);host.field('note','内容',t.note||t.question||'','textarea',true)}
async function whiteboardReviewRelation(elements,selected,board){
 const current=sourceContext();if(!current())return;
 try{const chosen=elements.filter(e=>selected[e.id]&&e.customData?.bindingId);if(chosen.length!==2)throw Error('请框选一条证据卡片和一条结论卡片，再确认关系');const bindings=await Promise.all(chosen.map(e=>host.api('/api/canvases/'+board+'/bindings/'+e.customData.bindingId)));if(!current())return;const sources=bindings.map(b=>b.source);if(sources.some(s=>s?.kind!=='project')||sources[0].projectId!==sources[1].projectId)throw Error('请选择同一研究项目的证据与结论');const records=sources.map(whiteboardSourceValue),evidence=records.find(r=>r?.kind==='evidence'),claim=records.find(r=>r?.kind==='claim');if(!evidence||!claim||evidence.questionId!==claim.questionId)throw Error('请选择同一研究问题的证据与结论');const t=host.workspace.data.topics.find(t=>t.id===sources[0].projectId),q=host.projectData(t).questions.find(q=>q.id===evidence.questionId);host.projectRecordEditor(t,q,'evidence',evidence);host.notify('请在表单中核对立场与引用后保存')
 }catch(e){if(current())host.notify(e.message,true)}
}
return {whiteboardSources,whiteboardSourceValue,whiteboardOpenSource,whiteboardReviewRelation};
}
