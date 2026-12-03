// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
function clearNotes(){globalThis.clearTimeout?.(host.noteTimer);host.noteDraft=null;host.activeNoteId=null;host.noteQuery='';host.noteSource=false}
function notes(p){
 if(host.noteDraft&&host.noteDraft.owner!==host.session.user?.id)clearNotes();
 const list=host.noteEntries(),saved=(host.workspace.data.notes||[]).find(n=>n.id===host.noteDraft?.id);
 if(host.noteDraft&&saved&&!host.noteDraft.dirty&&!host.noteDraft.error&&saved.updatedAt!==host.noteDraft.base.updatedAt)host.openNoteDraft(saved);
 if(host.noteDraft&&!saved&&!host.noteDraft.isNew){if(host.noteDraft.dirty||host.noteDraft.error){host.noteDraft.conflict=true;host.noteDraft.error='这篇笔记已在其他页面删除，正文仍保留在这里';globalThis.clearTimeout?.(host.noteTimer)}else host.noteDraft=null;}
 if(!host.noteDraft){const first=(host.workspace.data.notes||[]).find(n=>n.id===host.activeNoteId)||[...(host.workspace.data.notes||[])].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];if(first)host.openNoteDraft(first)}
 host.renderNoteList();
 const shell=host.el('div','note-shell');
 if(!host.noteDraft){const empty=host.el('div','note-welcome');host.append(empty,host.el('h2','','Markdown 笔记'),host.btn('新建笔记',host.newNote,'primary'));if(host.canvasNoteReturnCurrent())empty.append(host.btn('返回画布',()=>void host.canvasReturnFromNote(),'text-btn'));shell.append(empty);p.append(shell);return}
 const bar=host.el('div','note-toolbar'),title=host.el('div','note-window-title',host.noteTitle(host.noteDraft.body));title.id='noteWindowTitle';
 if(host.canvasNoteReturnCurrent()){const back=host.btn('‹ 返回画布',()=>void host.canvasReturnFromNote(),'text-btn canvas-note-return');bar.append(back)}bar.append(title);
 const page=host.el('article','note-page'+(host.noteSource?' note-page-source':''));page.id='notePage';page.setAttribute('aria-label','笔记正文');
 const foot=host.el('footer','note-footer'),source=host.btn('',host.toggleNoteSource,'note-foot-button'+(host.noteSource?' active':''));source.innerHTML=host.icons.code;source.setAttribute('aria-label',host.noteSource?'返回实时预览':'源代码模式');source.title=(host.noteSource?'返回实时预览':'源代码模式')+'（Ctrl+/）';source.setAttribute('aria-pressed',String(host.noteSource));
 const status=host.el('div','note-status');status.id='noteStatus';host.append(foot,source,status);
 host.append(shell,bar,page,foot);p.append(shell);host.renderNoteBody();host.noteStatus()
}
return {notes};
}
