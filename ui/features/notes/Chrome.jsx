import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Header({title,back,act}){return <>{back&&<button type="button" className="text-btn canvas-note-return" onClick={()=>act('back')}>‹ 返回画布</button>}<div className="note-window-title" id="noteWindowTitle">{title}</div></>}
function ModeButton({source,icon,act}){const label=source?'返回实时预览':'源代码模式';return <button type="button" className={'note-foot-button'+(source?' active':'')} aria-label={label} aria-pressed={source} title={label+'（Ctrl+/）'} onClick={()=>act('source')}><span aria-hidden="true" dangerouslySetInnerHTML={{__html:icon}}/></button>}
function Welcome({back,act}){return <><h2>Markdown 笔记</h2><button type="button" className="primary" onClick={()=>act('new')}>新建笔记</button>{back&&<button type="button" className="text-btn" onClick={()=>act('back')}>返回画布</button>}</>}
export function createNoteChromeController(runtime){
 let active=null;
 function dispose(){active?.dispose()}
 function mount(){
  dispose();const draft=runtime.noteDraft,owner=runtime.session.user?.id,epoch=runtime.session.epoch,shell=runtime.el('div','note-shell'),roots=[];
  let status=null,disposed=false,connected=false;
  const current=()=>!disposed&&active?.shell===shell&&shell.isConnected&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&runtime.route.view==='notes'&&runtime.noteDraft===draft;
  const act=action=>{if(!current())return;if(action==='source')runtime.toggleNoteSource();if(action==='new')void runtime.newNote();if(action==='back'&&runtime.canvasNoteReturnCurrent())void runtime.canvasReturnFromNote()};
  const view={shell,current,dispose(){if(disposed)return;disposed=true;observer.disconnect();if(status)runtime.disposeNoteStatus(status);roots.forEach(unmountReact);if(active===view)active=null}};
  const observer=new MutationObserver(()=>{if(shell.isConnected)connected=true;else if(connected)view.dispose()});observer.observe(document.body,{childList:true,subtree:true});
  active=view;
  if(!draft){const welcome=runtime.el('div','note-welcome');shell.append(welcome);roots.push(welcome);view.refresh=()=>mountReact(welcome,<Welcome back={runtime.canvasNoteReturnCurrent()} act={act}/>)}
  else{
   const bar=runtime.el('div','note-toolbar'),page=runtime.el('article','note-page'+(runtime.noteSource?' note-page-source':'')),foot=runtime.el('footer','note-footer'),mode=runtime.el('span','note-mode-control');
   page.id='notePage';page.setAttribute('aria-label','笔记正文');status=runtime.el('div','note-status');status.id='noteStatus';foot.append(mode,status);shell.append(bar,page,foot);roots.push(bar,mode);
   view.refresh=()=>{mountReact(bar,<Header title={runtime.noteTitle(draft.body)} back={runtime.canvasNoteReturnCurrent()} act={act}/>);mountReact(mode,<ModeButton source={runtime.noteSource} icon={runtime.icons.code} act={act}/>)};
  }
  view.refresh();return shell;
 }
 function refresh(){if(active?.current())active.refresh()}
 return {mount,refresh,dispose};
}
