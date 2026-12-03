import {useLayoutEffect, useRef} from 'react';
import {mountReact} from '../../core/react-mount.jsx';

const isContextKey = event => event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10';
function CollectionRow({row, inLibrary, canDrop, icons, onOpen, onFold, onContext, bindDrop, onDragStart, onDragEnd}) {
  const ref = useRef(null), root = row.id === 'all', trash = Boolean(row.trash);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!canDrop) return;
    bindDrop(node, trash ? {kind:'trash'} : {kind:'collection',id:row.id});
    return () => {node.ondragover = node.ondragleave = node.ondrop = null;node.classList.remove('drop-target')};
  }, [canDrop, bindDrop, row.id, trash]);
  const context = event => {if (!root) onContext(event, row.id, trash)};
  const arrows = event => {
    if (row.hasChildren && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();onFold(row.id, event.key === 'ArrowRight');
    }
  };
  const icon = trash ? 'trash' : root ? 'library' : 'folder';
  return <div ref={ref} className={'collection-tree-row' + (inLibrary ? '' : ' collection-compact-row') + (row.active ? ' active' : '') + (trash ? ' collection-trash-row' : '')}
    data-collection-id={row.id} data-depth={row.depth+1} style={{'--collection-depth':row.depth+1}}
    draggable={canDrop && !root && !trash} onContextMenu={context}
    onDragStart={canDrop && !root && !trash ? event => onDragStart(event,{kind:'collection',id:row.id}) : undefined}
    onDragEnd={canDrop ? onDragEnd : undefined}>
    {row.hasChildren && (inLibrary || !root) ? <button type="button" className="collection-toggle" aria-label={(row.expanded ? '收起' : '展开')+row.name} aria-expanded={row.expanded}
      onClick={() => onFold(row.id)} onKeyDown={arrows}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
    </button> : <span className="collection-toggle-spacer" aria-hidden="true"/>}
    <button type="button" className={'collection' + (row.active ? ' active' : '')} title={row.name} aria-current={row.active ? 'page' : undefined}
      aria-haspopup={!root ? 'menu' : undefined} aria-keyshortcuts={!root ? 'Shift+F10' : undefined}
      onClick={() => onOpen(row.id)} onKeyDown={event => {if (!root && isContextKey(event)) context(event);else arrows(event)}}>
      <span className="collection-label">
        {inLibrary && <span className={'library-glyph library-glyph-'+icon} aria-hidden="true" dangerouslySetInnerHTML={{__html:icons[icon]}}/>}
        <span className="collection-name">{row.name}</span>
      </span>
      <span className="collection-count">{row.count}</span>
    </button>
  </div>;
}
function Collections({rows, ...props}) {return <>{rows.map(row => <CollectionRow key={row.id} row={row} {...props}/>)}</>}
export function renderCollections(container, props) {return mountReact(container, <Collections {...props}/>)}
