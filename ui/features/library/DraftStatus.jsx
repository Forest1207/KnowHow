import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function DraftStatus({error,busy,onRetry,onReconcile}) {
  return <><span id="librarySaveStatus" className="hint" role="status">{error||''}</span>
    <button type="button" className="text-btn" disabled={busy} hidden={!error} onClick={onRetry}>重试保存</button>
    <button type="button" className="text-btn" disabled={busy} hidden={!error} onClick={onReconcile}>核对云端</button>
  </>;
}
export function renderDraftStatus(container,props){container.hidden=!props.error;return mountReact(container,<DraftStatus {...props}/>)}
export const disposeDraftStatus=unmountReact;
