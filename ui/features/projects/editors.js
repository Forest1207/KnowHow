export function createProjectEditors(host,ports){
function createProject(){const id=host.projectDraftId('create'),qid=id+'-core';host.projectEditor('新建研究项目',id,'create',f=>({type:'create',title:f.get('name').trim()||f.get('core').trim().slice(0,80),question:f.get('core').trim(),questionId:qid}),()=>{const core=host.field('core','核心研究问题','','textarea',true);core.required=true;core.maxLength=2000;host.field('name','项目简称（选填）').maxLength=300})}
function projectQuestionEditor(t,kind,existing){const id=existing?.id||host.projectDraftId(t.id+':question:'+kind);host.projectEditor(existing?'编辑问题':'新增'+(kind==='gap'?'未解决问题':'研究问题'),t.id,t.id+':question:'+(existing?.id||kind),f=>({type:'question.save',question:{id,kind,text:f.get('text').trim(),status:f.get('status')}}),()=>{const input=host.field('text','问题',existing?.text,'textarea',true);input.required=true;input.maxLength=2000;host.projectSelectField('status','状态',host.projectStatuses.map(s=>[s,s]),existing?.status||'未开始')})}
function projectDelete(t,operation,message,key){host.projectEditor('确认删除',t.id,t.id+':delete:'+key,()=>operation,()=>{host.$('#fields').append(host.el('p','wide',message))})}
function linkProjectSource(t,q){const sources=[...host.liveItems().map(i=>({kind:'item',id:i.id,label:i.title})),...(host.workspace.data.notes||[]).map(n=>({kind:'note',id:n.id,label:host.noteTitle(n.body)}))];if(!sources.length){host.notify('请先添加文献或笔记');return}const id=host.projectDraftId(t.id+':link:'+q.id);host.projectEditor('关联已有资料',t.id,t.id+':link:'+q.id,f=>{const s=sources[Number(f.get('source'))];if(!s)throw Error('请选择资料');return {type:'record.save',record:{id,questionId:q.id,kind:s.kind,sourceId:s.id,text:s.label}}},()=>host.projectSelectField('source','资料',sources.map((s,i)=>[String(i),host.projectKinds[s.kind]+' · '+s.label]),'0'))}
function projectReadingEditor(t,item){const old=host.projectData(t).reading.find(r=>r.itemId===item.id)?.status||'未读';host.projectEditor('阅读状态 · '+item.title,t.id,t.id+':read:'+item.id,f=>({type:'reading.set',itemId:item.id,status:f.get('status')}),()=>host.projectSelectField('status','阅读状态',host.projectModel.READING_STATUSES.map(s=>[s,s]),old))}
function projectAssessmentEditor(t,r){
 const claim=r.kind==='claim',a=r.assessment||{};
 host.projectEditor(claim?'评估结论置信度':'评估证据质量',t.id,t.id+':assessment:'+r.id,f=>({type:'assessment.save',id:r.id,rating:f.get('rating'),rationale:f.get('rationale').trim(),limitations:f.get('limitations').trim(),resolution:f.get('resolution').trim()}),()=>{
  host.$('#fields').append(host.el('p','wide hint','人工评估需说明研究设计、样本、偏倚、适用范围及来源独立性。等级不是统计概率，证据数量不会自动提高等级。'));
  host.projectSelectField('rating',claim?'置信度':'证据质量',(claim?host.projectModel.CONFIDENCE:host.projectModel.EVIDENCE_QUALITY).map(v=>[v,v]),a.rating||'未评估');
  const rationale=host.field('rationale','判断依据',a.rationale||'','textarea',true);rationale.required=true;rationale.maxLength=4000;
  host.field('limitations','局限与适用条件',a.limitations||'','textarea',true).maxLength=4000;
  host.field('resolution','分歧解释与待验证事项',a.resolution||'','textarea',true).maxLength=4000;
 });
}
return {createProject,projectQuestionEditor,projectDelete,linkProjectSource,projectReadingEditor,projectAssessmentEditor};
}
