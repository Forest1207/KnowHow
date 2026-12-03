export function createProjectAnalysis(host,ports){
function askProject(t,q){if(host.researchNavigationBlocked())return;host.researchFromTopic(t);host.draftProjectChat={id:t.id,questionId:q?.id||''};host.researchQuestion=q?.text||'';host.researchRefresh()}
function projectAnalysisPrompt(t,q){
 if(host.researchNavigationBlocked())return;askProject(t,q);
 host.researchQuestion='请分析当前研究'+(q?'问题':'项目')+'的证据。逐项列出结论及记录 ID、支持与反对证据、实际来源摘录与范围；比较研究对象、方法、样本、偏倚及适用条件，区分真正结果冲突与研究条件差异。识别重复来源及缺失证据。给出证据立场、质量和结论置信度的建议及理由，但不要把数量当作可靠性或概率。没有材料就明确无法判断。最后给出需人工确认的修改建议和下一步任务，不把建议描述成已保存的结果。';host.researchRefresh();
}
function renderProjectAnalysis(parent,t){
 const data=host.projectData(t);parent.append(host.el('p','hint','冲突提示依据已有立场关系；它表示需要复核，不代表已经证明结论矛盾。AI 建议经核对后可保存为结论或任务，评级与立场由你确认。'),host.btn('AI 分析项目证据',()=>projectAnalysisPrompt(t),'primary'));
 for(const q of data.questions){const section=host.block(parent,q.text);section.append(host.btn('AI 分析此问题',()=>projectAnalysisPrompt(t,q),'outline'));const claims=data.records.filter(r=>r.questionId===q.id&&r.kind==='claim');if(!claims.length)section.append(host.el('p','hint','暂无结论，可先在研究问题下记录结论与证据。'));
  for(const c of claims){const a=host.projectModel.evidenceAnalysis(host.workspace.data,t,c),card=host.el('article','project-record');card.append(host.el('h3','',c.text),host.el('p','',`人工置信度：${c.assessment?.rating||'未评估'}${a.assessmentStale?' · 材料已变化，待复核':''}`));for(const w of a.warnings)card.append(host.el('p','project-warning',w));if(!a.warnings.length)card.append(host.el('p','hint','未发现规则可识别的缺口；仍需人工核对研究质量。'));
   if(c.assessment){for(const [label,key]of [['判断依据','rationale'],['局限','limitations'],['分歧解释','resolution']])if(c.assessment[key])card.append(host.el('p','',label+'：'+c.assessment[key]))}
   card.append(host.btn('评估结论',()=>ports.projectAssessmentEditor(t,c),'outline'));for(const stance of host.projectModel.STANCES){if(!a.groups[stance].length)continue;const group=host.block(card,stance);for(const e of a.groups[stance])ports.renderProjectRecord(group,t,q,e)}section.append(card);
  }
 }
}
return {askProject,projectAnalysisPrompt,renderProjectAnalysis};
}
