import {mountReact} from '../../core/react-mount.jsx';

function NavigationButton({icon, label, active, onClick}) {
  return <button type="button" className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} onClick={onClick}>
    <span className="row-icon" dangerouslySetInnerHTML={{__html:icon}}/>
    <span className="row-label">{label}</span>
  </button>;
}
function Sidebar({views, view, labels, icons, showBoards, boardHome, onNavigate, onBoards}) {
  return <>
    {views.filter(key => key !== 'web' && key !== 'notes').map(key => <NavigationButton key={key} icon={icons[key]} label={labels[key]} active={view === key} onClick={() => onNavigate(key)}/>)}
    {showBoards && <>
      <div className="canvas-file-list-heading"><span>研究白板</span><button type="button" className="canvas-file-create" aria-label="打开白板列表" title="打开白板列表" onClick={onBoards}>+</button></div>
      <div className="canvas-file-list" aria-label="画布文件"><NavigationButton icon={icons.map} label="研究白板" active={boardHome} onClick={onBoards}/></div>
    </>}
  </>;
}
function History({items, selected, onOpen}) {
  return <>{items.slice(0,30).map(item => <button type="button" key={item.id} className={'history-item' + (selected === item.id ? ' active' : '')} aria-current={selected === item.id ? 'page' : undefined} onClick={() => onOpen(item.id)}>{item.title}</button>)}</>;
}
export function renderSidebar(container, props) {return mountReact(container, <Sidebar {...props}/>)}
export function renderHistory(container, props) {return mountReact(container, <History {...props}/>)}
