// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
function clearNotes(){globalThis.clearTimeout?.(host.noteTimer);host.noteDraft=null;host.activeNoteId=null;host.noteQuery='';host.noteSource=false}
function notes(p){
 if(host.noteDraft&&(host.noteDraft.owner!==host.session.user?.id||host.noteDraft.epoch!==host.session.epoch))clearNotes();
 const list=host.noteEntries(),saved=(host.workspace.data.notes||[]).find(n=>n.id===host.noteDraft?.id);
 if(host.noteDraft&&saved&&!host.noteDraft.dirty&&!host.noteDraft.error&&saved.updatedAt!==host.noteDraft.base.updatedAt)host.openNoteDraft(saved);
 if(host.noteDraft&&!saved&&!host.noteDraft.isNew){if(host.noteDraft.dirty||host.noteDraft.error){host.noteDraft.conflict=true;host.noteDraft.error='这篇笔记已在其他页面删除，正文仍保留在这里';globalThis.clearTimeout?.(host.noteTimer)}else host.noteDraft=null;}
 if(!host.noteDraft){const first=(host.workspace.data.notes||[]).find(n=>n.id===host.activeNoteId)||[...(host.workspace.data.notes||[])].sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];if(first)host.openNoteDraft(first)}
 host.renderNoteList();
 const shell=host.mountNoteChrome();p.append(shell);if(host.noteDraft){host.renderNoteBody();host.noteStatus()}
}
return {notes};
}
