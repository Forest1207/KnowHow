import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Outputs({outputs,basis,act}) {
 return <>
  <div className="project-actions">
   <button type="button" className="primary" onClick={()=>act('report')}>生成研究成果</button>
   <button type="button" className="outline" onClick={()=>act('outline')}>生成综述提纲</button>
   <button type="button" className="outline" onClick={()=>act('ai')}>AI 协助综述</button>
  </div>
  <p className="hint">自动生成的初稿依据项目记录组织；AI 可进一步辅助论证。保存版本后可导出 Markdown 或含来源的 JSON。</p>
  {[...outputs].reverse().map(output=><article className="panel" key={output.id} data-output-id={output.id}>
   <h3>{output.title}</h3>
   <p className="hint">{new Date(output.createdAt).toLocaleString()} · {output.basis===basis?'基于当前项目记录':'项目材料已变化，旧版本供追溯'}</p>
   <details><summary>查看全文</summary><pre className="project-output-preview">{output.content}</pre></details>
   <div className="project-actions">
    <button type="button" className="text-btn" onClick={()=>act('basis',output.id)}>查看研究依据</button>
    <button type="button" className="outline" onClick={()=>act('markdown',output.id)}>导出 Markdown</button>
    <button type="button" className="outline" onClick={()=>act('json',output.id)}>导出 JSON</button>
    <button type="button" className="text-btn" onClick={()=>act('copy',output.id)}>复制为新版本</button>
    <button type="button" className="text-btn" onClick={()=>act('delete',output.id)}>删除版本</button>
   </div>
  </article>)}
  {!outputs.length&&<div className="empty"><h3>尚无成果版本</h3><p>生成初稿，核对引用与结论后保存。</p></div>}
 </>;
}
export function renderOutputs(root,props){return mountReact(root,<Outputs {...props}/>)}
export const disposeOutputs=unmountReact;
