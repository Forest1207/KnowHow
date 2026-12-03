import {RecordMount} from './RecordMount.jsx';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Questions({topic,data,stances,kinds,renderRecord,current,act}) {
 const recordView=(question,record)=><RecordMount key={record.id} topic={topic} question={question} record={record} renderRecord={renderRecord}/>;
 return <div onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}>
  {[['question','研究问题'],['gap','未解决问题']].map(([kind,heading])=><section className="panel" key={kind}>
   <div className="detailhead"><h2>{heading}</h2><button type="button" className="outline" aria-label={'添加'+heading} onClick={()=>act('create',null,kind)}>添加</button></div>
   {data.questions.filter(question=>question.kind===kind).map(question=>{
    const records=data.records.filter(record=>record.questionId===question.id),pending=records.filter(record=>record.kind==='evidence'&&!record.links.length),others=records.filter(record=>['task','item','note'].includes(record.kind));
    return <section className="project-question" key={question.id} id={'project-question-'+question.id}>
     <h3>{question.text}</h3><span className="pill">{question.status}</span>
     <div className="project-actions">
      <button type="button" className="text-btn" onClick={()=>act('edit',question.id)}>编辑问题</button>
      <button type="button" className="text-btn" onClick={()=>act('link',question.id)}>关联资料</button>
      <button type="button" className="text-btn" onClick={()=>act('ask',question.id)}>围绕此问题提问</button>
      <button type="button" className="text-btn" onClick={()=>act('pin',question.id)}>同步问题到画布</button>
      {['claim','evidence','task'].map(kind=><button type="button" className="outline" key={kind} onClick={()=>act('record',question.id,kind)}>添加{kinds[kind]}</button>)}
      <button type="button" className="text-btn" onClick={()=>act('delete',question.id)}>删除问题</button>
     </div>
     {records.filter(record=>record.kind==='claim').map(claim=><section className="project-claim" key={claim.id}>
      {recordView(question,claim)}
      <div className="project-evidence-columns">{stances.map(stance=>{
       const matches=records.filter(record=>record.kind==='evidence'&&record.links.some(link=>link.claimId===claim.id&&link.stance===stance));
       return <section className="project-evidence-column" key={stance}><h4>{stance}</h4>{matches.map(record=>recordView(question,record))}{!matches.length&&<p className="hint">暂无证据</p>}</section>;
      })}</div>
     </section>)}
     {!!pending.length&&<section className="detailblock"><h3>待分类证据</h3>{pending.map(record=>recordView(question,record))}</section>}
     {!!others.length&&<section className="detailblock"><h3>资料与行动</h3>{others.map(record=>recordView(question,record))}</section>}
    </section>;
   })}
  </section>)}
 </div>;
}
export function renderQuestions(root,props){return mountReact(root,<Questions {...props}/>)}
export const disposeQuestions=unmountReact;
