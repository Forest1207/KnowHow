import {mountReact,unmountReact} from '../../core/react-mount.jsx';

function ConflictReview({rows,missing,onLocal,onCloud}) {
  return <><h3>核对修改</h3>{missing?<p className="hint">云端已没有此条目，请复制保留需要的内容。</p>:<>
    <dl className="library-conflict-fields">{rows.map(row=><div key={row.key}>
      <dt>{row.label}</dt><dd><span>云端</span><pre>{row.remote}</pre></dd><dd><span>我的修改</span><pre>{row.local}</pre></dd>
    </div>)}</dl>
    <div className="library-conflict-actions"><button type="button" className="outline" onClick={onLocal}>采用我的修改</button><button type="button" className="text-btn" onClick={onCloud}>采用云端内容</button></div>
  </>}</>;
}
export function renderConflictReview(container,props){return mountReact(container,<ConflictReview {...props}/>)}
export const disposeConflictReview=unmountReact;
