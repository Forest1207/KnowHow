import {mountReact} from '../../core/react-mount.jsx';

function Tags({tags, selected, onToggle}) {
  if (!tags.length) return <span className="hint" role="status">暂无标签</span>;
  return <>{tags.map(([name,count]) => <button type="button" key={name} className={'library-tag'+(selected===name?' active':'')} aria-pressed={selected===name} onClick={()=>onToggle(name)}>
    <span>{name}</span><span>{count}</span>
  </button>)}</>;
}
export function renderTags(container,props) {return mountReact(container,<Tags {...props}/>)}
