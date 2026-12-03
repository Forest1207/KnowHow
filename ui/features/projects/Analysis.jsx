import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Evidence({topic,question,record,renderRecord}) {
 const ref=useRef(null);
 useLayoutEffect(()=>{
  const node=ref.current,dispose=renderRecord(node,topic,question,record);
  return ()=>{node.replaceChildren();queueMicrotask(()=>dispose?.())};
 },[topic,question,record,renderRecord]);
 return <div ref={ref}/>;
}
function Analysis({topic,questions,stances,renderRecord,current,act}) {
 return <div onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}>
  <p className="hint">冲突提示依据已有立场关系；它表示需要复核，不代表已经证明结论矛盾。AI 建议经核对后可保存为结论或任务，评级与立场由你确认。</p>
  <button type="button" className="primary" onClick={()=>act('project')}>AI 分析项目证据</button>
  {questions.map(({question,claims})=><section key={question.id} className="panel project-analysis-question" data-question-id={question.id}>
   <h2>{question.text}</h2><button type="button" className="outline" onClick={()=>act('question',question.id)}>AI 分析此问题</button>
   {!claims.length&&<p className="hint">暂无结论，可先在研究问题下记录结论与证据。</p>}
   {claims.map(({claim,analysis})=><article className="project-record" key={claim.id} data-claim-id={claim.id}>
    <h3>{claim.text}</h3><p>人工置信度：{claim.assessment?.rating||'未评估'}{analysis.assessmentStale?' · 材料已变化，待复核':''}</p>
    {analysis.warnings.map((warning,index)=><p className="project-warning" key={index}>{warning}</p>)}
    {!analysis.warnings.length&&<p className="hint">未发现规则可识别的缺口；仍需人工核对研究质量。</p>}
    {claim.assessment&&[['判断依据','rationale'],['局限','limitations'],['分歧解释','resolution']].map(([label,key])=>claim.assessment[key]&&<p key={key}>{label}：{claim.assessment[key]}</p>)}
    <button type="button" className="outline" onClick={()=>act('assess',question.id,claim.id)}>评估结论</button>
    <div className="project-evidence-columns">{stances.filter(stance=>analysis.groups[stance].length).map(stance=><section className="project-evidence-column" key={stance}>
     <h4>{stance}</h4>{analysis.groups[stance].map(record=><Evidence key={record.id} topic={topic} question={question} record={record} renderRecord={renderRecord}/>)}
    </section>)}</div>
   </article>)}
  </section>)}
  {!questions.length&&<p className="hint">尚无研究问题，请先添加问题并关联资料。</p>}
 </div>;
}
export function renderAnalysis(root,props){return mountReact(root,<Analysis {...props}/>)}
export const disposeAnalysis=unmountReact;
