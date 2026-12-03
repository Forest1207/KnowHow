import {useLayoutEffect,useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
const tabs=[['overview','总览'],['questions','研究问题'],['sources','资料'],['tasks','任务'],['analysis','证据分析'],['canvas','画布联动'],['outputs','研究成果']];
export function ProjectDirectory({projects,act}) {
 return <><div className="titleline"><h1>研究项目</h1><button type="button" className="primary" onClick={()=>act('create')}>新建研究项目</button></div>
  <div className="cards">{projects.map(({topic,data,stats})=><article className="panel" key={topic.id}>
   <button type="button" className="topic-title text-btn" onClick={()=>act('open',topic.id)}>{topic.title}</button>
   <p>{data.questions.find(question=>question.kind==='question')?.text||'尚无研究问题'}</p>
   <p className="hint">{data.questions.length} 个问题 · {stats.tasks} 项待办 · 已读 {stats.read}/{stats.total}</p>
  </article>)}</div>
  {!projects.length&&<div className="empty"><h2>还没有研究项目</h2><p>从一个想解决的问题开始。</p></div>}
 </>;
}
export function ProjectHeader({topic,tab,whiteboard,act}) {
 return <>{whiteboard&&<button type="button" className="text-btn" onClick={()=>act('board')}>返回研究白板</button>}
  <button type="button" className="text-btn" onClick={()=>act('all')}>‹ 全部项目</button>
  <div className="titleline"><h1>{topic.title}</h1><button type="button" className="primary" onClick={()=>act('ask')}>项目提问</button></div>
  <nav className="project-tabs" aria-label="项目页面">{tabs.map(([key,label])=><button type="button" key={key} className={tab===key?'primary':'outline'} aria-current={tab===key?'page':undefined} onClick={()=>act('tab',key)}>{label}</button>)}</nav>
 </>;
}
function Task({topic,question,record,renderRecord}) {
 const ref=useRef(null);
 useLayoutEffect(()=>{const node=ref.current,dispose=renderRecord(node,topic,question,record,{compact:true});return ()=>{node.replaceChildren();queueMicrotask(()=>dispose?.())}},[topic,question,record,renderRecord]);
 return <div ref={ref}/>;
}
export function ProjectOverview({topic,data,stats,renderRecord,act}) {
 const metrics=[...Object.entries(stats.questions),['未解决问题',stats.gaps],['待办任务',stats.tasks],['逾期任务',stats.overdue],['已读文献',stats.read+'/'+stats.total]];
 const tasks=data.records.filter(record=>record.kind==='task'&&!['已完成','已取消'].includes(record.status)).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')).slice(0,5);
 return <>
  <section className="panel"><h2>核心研究问题</h2><p>{data.questions.find(question=>question.kind==='question')?.text||'请添加研究问题'}</p></section>
  <div className="project-metrics">{metrics.map(([label,value])=><div className="panel" key={label}><strong>{String(value)}</strong><span>{label}</span></div>)}</div>
  <section className="detailblock"><h3>待推进的问题</h3>{data.questions.filter(question=>question.status!=='已有结论').slice(0,8).map(question=><button type="button" className="text-btn" key={question.id} onClick={()=>act('question',question.id)}>{question.text}</button>)}</section>
  <section className="detailblock"><h3>下一步任务</h3>{tasks.map(record=><Task key={record.id} topic={topic} question={data.questions.find(question=>question.id===record.questionId)} record={record} renderRecord={renderRecord}/>)}{!tasks.length&&<p className="hint">暂无待办任务。可在研究问题下添加。</p>}</section>
 </>;
}
export function renderHome(root,Component,props,current){return mountReact(root,<div onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}><Component {...props}/></div>)}
export const disposeHome=unmountReact;
