import {flushSync} from 'react-dom';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function EditorStatus({error,saving,canReload,canRetry,comparison,onReload,onRetry,onDiscard}){
 return <><p className="project-form-error" role="status">{error}</p><div className="project-editor-actions"><button type="button" className="outline" hidden={!canReload} disabled={saving} onClick={onReload}>载入最新项目，保留草稿</button><button type="button" className="outline" hidden={!canRetry} disabled={saving} onClick={onRetry}>重试原操作</button><button type="button" className="text-btn" disabled={saving} onClick={onDiscard}>放弃此草稿</button></div>{comparison!==undefined&&<details id="projectConflictComparison"><summary>查看最新云端问题与记录</summary><pre>{JSON.stringify(comparison,null,2)}</pre></details>}</>;
}
export function renderProjectEditorStatus(container,props){flushSync(()=>mountReact(container,<EditorStatus {...props}/>))}
export const disposeProjectEditorStatus=unmountReact;
