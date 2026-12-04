/** Scoped to the reader's own dialog; other dialogs and text editing keep their keys. */
export function installReaderShortcuts(shell,{session,escape}){
 const keydown=e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229||shell.hidden||!shell.open||e.target.closest?.('dialog')!==shell)return;
  const active=session();if(!active||active.failed())return;
  const mod=e.ctrlKey||e.metaKey;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();escape();return}
  if(mod&&e.key.toLowerCase()==='f'){e.preventDefault();active.focusSearch();return}
  const editing=e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])');
  if(editing)return;
  if(mod&&['=','+','-'].includes(e.key)){e.preventDefault();active.zoomBy(e.key==='-'?-.25:.25);return}
  if(mod||e.altKey)return;
  const info=active.pageInfo();if(!info||info.pages<2)return;
  const next={ArrowLeft:info.page-1,PageUp:info.page-1,ArrowRight:info.page+1,PageDown:info.page+1,Home:1,End:info.pages}[e.key];
  if(next!==undefined){e.preventDefault();active.goPage(Math.max(1,Math.min(info.pages,next)))}
 };
 shell.addEventListener('keydown',keydown);
 return ()=>shell.removeEventListener('keydown',keydown);
}
