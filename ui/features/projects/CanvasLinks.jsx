import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function CanvasLinks({questions,boards,loading,error,current,pin,open,retry}) {
 return <div onClickCapture={event=>{if(!current()){event.preventDefault();event.stopPropagation()}}}>
  <p className="hint">将研究问题或记录加入白板，核对后共享摘要。</p>
  {questions.map(question=><article className="panel" key={question.id}><h3>{question.text}</h3><button type="button" className="outline" onClick={()=>pin(question.id)}>添加到白板</button></article>)}
  <section className="detailblock" aria-busy={loading}><h3>已关联白板</h3>
   {loading&&<p className="hint" role="status">正在读取关联…</p>}
   {error&&<div role="status"><p className="hint">{error}</p><button type="button" className="text-btn" disabled={loading} onClick={retry}>重试</button></div>}
   {boards.map(board=><article className="project-record" key={board.boardId}><button type="button" className="text-btn" onClick={()=>open(board.boardId)}>{board.title}</button><span className="hint">{board.count} 条研究记录</span></article>)}
   {!loading&&!error&&!boards.length&&<p className="hint">尚未关联白板。</p>}
  </section>
 </div>;
}
export function renderCanvasLinks(root,props){return mountReact(root,<CanvasLinks {...props}/>)}
export const disposeCanvasLinks=unmountReact;
