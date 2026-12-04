import {RecordMount as Evidence} from './RecordMount.jsx';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Analysis({topic,questions,stances,renderRecord,current,act}) {
 return <div onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}>
  <button type="button" className="primary" onClick={()=>act('project')}>AI 分析项目证据</button>
  {questions.map(({question,claims})=><section key={question.id} className="panel project-analysis-question" data-question-id={question.id}>
   <h2>{question.text}</h2><button type="button" className="outline" onClick={()=>act('question',question.id)}>AI 分析此问题</button>
   {!claims.length&&<p className="hint">暂无结论。</p>}
   {claims.map(({claim,analysis})=><article className="project-record" key={claim.id} data-claim-id={claim.id}>
    <h3>{claim.text}</h3><p>人工置信度：{claim.assessment?.rating||'未评估'}{analysis.assessmentStale?' · 材料已变化，待复核':''}</p>
    {analysis.warnings.map((warning,index)=><p className="project-warning" key={index}>{warning}</p>)}
    {claim.assessment&&[['判断依据','rationale'],['局限','limitations'],['分歧解释','resolution']].map(([label,key])=>claim.assessment[key]&&<p key={key}>{label}：{claim.assessment[key]}</p>)}
    <button type="button" className="outline" onClick={()=>act('assess',question.id,claim.id)}>评估结论</button>
    <div className="project-evidence-columns">{stances.filter(stance=>analysis.groups[stance].length).map(stance=><section className="project-evidence-column" key={stance}>
     <h4>{stance}</h4>{analysis.groups[stance].map(record=><Evidence key={record.id} topic={topic} question={question} record={record} renderRecord={renderRecord}/>)}
    </section>)}</div>
   </article>)}
  </section>)}
  {!questions.length&&<p className="hint">尚无研究问题。</p>}
 </div>;
}
export function renderAnalysis(root,props){return mountReact(root,<Analysis {...props}/>)}
export const disposeAnalysis=unmountReact;
