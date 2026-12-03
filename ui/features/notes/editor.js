// Explicit runtime ports keep this component independently testable.
export function createEditorController(runtime){
let noteSwitchGeneration=0;
function openNoteDraft(note,isNew=false){runtime.noteDraft={id:note.id,owner:runtime.session.user?.id,epoch:runtime.session.epoch,base:runtime.clone(note),body:note.body,blocks:runtime.noteBlocks(note.body),active:-1,caret:0,isNew,dirty:false,generation:0,error:'',conflict:false};if(!runtime.noteDraft.blocks.length)runtime.noteDraft.blocks=[''];runtime.activeNoteId=note.id;runtime.noteOutlineActive=-1}
function normalizeNoteBlocks(keep=runtime.noteDraft.active){const next=[];let active=-1;runtime.noteDraft.blocks.forEach((b,i)=>{if(i===keep){active=next.length;next.push(b)}else next.push(...runtime.noteBlocks(b))});if(!next.length)next.push('');runtime.noteDraft.blocks=next;runtime.noteDraft.active=active;return active}
function activateNoteBlock(i,caret){if(!runtime.noteDraft||noteComposing())return;const keep=normalizeNoteBlocks(i);runtime.noteDraft.caret=Math.max(0,Math.min(caret??runtime.noteDraft.blocks[keep].length,runtime.noteDraft.blocks[keep].length));renderNoteBody()}
function leaveNoteBlock(){if(!runtime.noteDraft||noteComposing()||runtime.noteDraft.active<0)return;normalizeNoteBlocks(-1);renderNoteBody()}
function noteSetBlocks(blocks,active,caret){if(!runtime.noteDraft||noteComposing())return;runtime.noteDraft.blocks=blocks.length?blocks:[''];runtime.noteDraft.active=active;runtime.noteDraft.caret=caret;noteChanged();renderNoteBody()}
function noteCaretFromPoint(e,node,src){try{const r=document.caretRangeFromPoint?.(e.clientX,e.clientY)||(()=>{const p=document.caretPositionFromPoint?.(e.clientX,e.clientY);return p&&{startContainer:p.offsetNode,startOffset:p.offset}})();if(!r||!node.contains?.(r.startContainer))return src.length;const walker=document.createTreeWalker(node,4);let before='',t;while((t=walker.nextNode())){if(t===r.startContainer){before+=t.nodeValue.slice(0,r.startOffset);break}before+=t.nodeValue}let at=0;for(const ch of before.replace(/\s+/g,'')){const found=src.indexOf(ch,at);if(found<0)break;at=found+1}return at}catch{return src.length}}
function noteBlockClass(src){return 'note-input note-input-'+runtime.noteLineType(src.split('\n')[0])+(/^#{1,6}\s/.test(src)?' note-input-h'+src.match(/^#+/)[0].length:'')}
function fitNoteInput(t){if(!t.style)return;t.style.height='auto';t.style.height=t.scrollHeight+'px'}
function noteComposing(draft=runtime.noteDraft){return Boolean(draft?.composing?.isConnected&&draft.composing===runtime.noteInput)}
function noteEditorCurrent(draft,input){return runtime.noteDraft===draft&&draft.owner===runtime.session.user?.id&&draft.epoch===runtime.session.epoch&&!runtime.session.expired&&runtime.route.view==='notes'&&input===runtime.noteInput&&input.isConnected}
function bindNoteComposition(input,draft){input.addEventListener('compositionstart',()=>{if(!noteEditorCurrent(draft,input))return;draft.composing=input;globalThis.clearTimeout?.(runtime.noteTimer)});input.addEventListener('compositionend',()=>{if(draft.composing===input)draft.composing=null;if(noteEditorCurrent(draft,input))input.oninput?.()})}
function renderNoteBody(){
 const page=runtime.$('#notePage'),draft=runtime.noteDraft;if(!page||!draft)return;if(noteComposing(draft)&&page.contains(runtime.noteInput))return;page.replaceChildren();runtime.noteInput=null;draft.composing=null;page.oncontextmenu=openNoteEditMenu;
 if(runtime.noteSource){const t=runtime.el('textarea','note-source');runtime.noteInput=t;t.value=runtime.noteDraft.body;t.spellcheck=false;t.setAttribute('aria-label','Markdown 源代码');t.oninput=()=>{if(!noteEditorCurrent(draft,t))return;draft.blocks=[t.value];noteChanged()};t.onkeydown=e=>noteShortcut(e,t);bindNoteComposition(t,draft);page.append(t);t.focus?.();return}
 let focusInput=null;
 runtime.noteDraft.blocks.forEach((src,i)=>{
  if(i===runtime.noteDraft.active){const t=runtime.el('textarea',noteBlockClass(src));t.value=src;t.rows=1;t.spellcheck=false;t.placeholder=runtime.noteDraft.blocks.length===1?'开始书写…':'';t.setAttribute('aria-label','编辑段落 Markdown');t.oninput=()=>{if(!noteEditorCurrent(draft,t))return;draft.blocks[i]=t.value;t.className=noteBlockClass(t.value);fitNoteInput(t);noteChanged()};t.onkeydown=e=>noteKey(e,t,i);bindNoteComposition(t,draft);t.onblur=()=>{setTimeout(()=>{if(noteEditorCurrent(draft,t)&&!noteComposing(draft)&&!runtime.noteMenu?.editor&&draft.active===i&&document.activeElement!==t)leaveNoteBlock()},0)};page.append(t);focusInput=runtime.noteInput=t;return}
  const node=runtime.noteDraft.blocks.length===1&&!src.trim()?runtime.el('p','note-placeholder','开始书写…'):runtime.noteBlockView(src,i);node.classList?.add?.('note-block');if(node.dataset)node.dataset.block=String(i);node.onmousedown=e=>{if(e.target?.closest?.('a')&&(e.ctrlKey||e.metaKey))return;e.preventDefault();activateNoteBlock(i,noteCaretFromPoint(e,node,src))};page.append(node)
 });
 const tail=runtime.el('div','note-tail');tail.setAttribute('aria-hidden','true');tail.onmousedown=e=>{e.preventDefault();if(e.button===2||noteComposing())return;const last=runtime.noteDraft.blocks.length-1;if(runtime.noteDraft.blocks[last].trim()){runtime.noteDraft.blocks.push('');activateNoteBlock(last+1,0)}else activateNoteBlock(last,0)};page.append(tail);
 if(focusInput){fitNoteInput(focusInput);focusInput.focus?.();focusInput.setSelectionRange?.(runtime.noteDraft.caret,runtime.noteDraft.caret)}
}
function noteWrap(t,before,after=before,placeholder=''){if(!noteEditorCurrent(runtime.noteDraft,t)||noteComposing())return;const a=t.selectionStart,b=t.selectionEnd,sel=t.value.slice(a,b)||placeholder;t.value=t.value.slice(0,a)+before+sel+after+t.value.slice(b);t.setSelectionRange?.(a+before.length,a+before.length+sel.length);t.oninput?.()}
function noteShortcut(e,t){
 if(e.isComposing||noteComposing()||e.keyCode===229)return false;
 const mod=(e.ctrlKey||e.metaKey)&&!e.altKey,k=String(e.key||'').toLowerCase();if(!mod)return false;
 if(k==='s'){e.preventDefault();globalThis.clearTimeout?.(runtime.noteTimer);saveNote();return true}
 if(k==='/'){e.preventDefault();e.stopPropagation?.();toggleNoteSource();return true}
 if(runtime.noteSource)return false;
 const wrap={b:['**'],i:['*'],e:['`'],k:['[','](https://)','链接文字']}[k];
 if(wrap&&!e.shiftKey){e.preventDefault();e.stopPropagation?.();noteWrap(t,...wrap);return true}
 if(k==='x'&&e.shiftKey){e.preventDefault();noteWrap(t,'~~');return true}
 return false
}
function noteKey(e,t,i){
 if(e.isComposing||noteComposing()||e.keyCode===229)return;
 if(noteShortcut(e,t))return;
 const v=t.value,a=t.selectionStart,b=t.selectionEnd,type=runtime.noteLineType(v.split('\n')[0]),blocks=runtime.noteDraft.blocks;
 if(e.key==='Escape'){e.preventDefault();t.blur?.();leaveNoteBlock();return}
 if(e.key==='Tab'&&(type==='list'||type==='code')){e.preventDefault();const start=v.lastIndexOf('\n',a-1)+1;if(e.shiftKey){const n=v.slice(start).match(/^( {1,2}|\t)/)?.[0].length||0;if(n){t.value=v.slice(0,start)+v.slice(start+n);t.setSelectionRange?.(Math.max(start,a-n),Math.max(start,b-n))}}else{t.value=v.slice(0,start)+'  '+v.slice(start);t.setSelectionRange?.(a+2,b+2)}t.oninput();return}
 if(e.key==='Enter'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey){
  if(!v.includes('\n')&&(runtime.noteFenceStart(v)||v.trim()==='$$')&&a===v.length){const close=v.trim()==='$$'?'$$':runtime.noteFenceStart(v).marker;{e.preventDefault();noteSetBlocks([...blocks.slice(0,i),v.trim()+'\n\n'+close,...blocks.slice(i+1)],i,v.trim().length+1);return}}
  if(type==='code'||type==='math'){const lines=v.split('\n'),closed=lines.length>1&&(type==='math'?/^\$\$\s*$/.test(lines.at(-1)):runtime.noteFenceEnd(lines.at(-1),runtime.noteFenceStart(lines[0])));if(closed&&a===v.length){e.preventDefault();noteSetBlocks([...blocks.slice(0,i+1),'',...blocks.slice(i+1)],i+1,0)}return}
  if(type==='table')return;
  e.preventDefault();const head=v.slice(0,a),tail=v.slice(b);
  const line=head.slice(head.lastIndexOf('\n')+1),list=line.match(runtime.noteListLine),quote=line.match(/^\s{0,3}>\s?/);
  if(type==='list'&&list){
   if(!line.slice(list[0].length).trim()&&!tail.split('\n')[0].trim()){const before=head.slice(0,head.length-line.length).replace(/\n$/,''),after=tail.replace(/^\n/,'');noteSetBlocks([...blocks.slice(0,i),...(before?[before]:[]),'',...(after?[after]:[]),...blocks.slice(i+1)],i+(before?1:0),0);return}
   const marker=list[1]+(/\d/.test(list[2])?(parseInt(list[2])+1)+list[2].slice(-1):list[2])+' '+(list[3]?'[ ] ':'');t.value=head+'\n'+marker+tail;t.setSelectionRange?.(a+1+marker.length,a+1+marker.length);t.oninput();return}
  if(type==='quote'&&quote){if(!line.slice(quote[0].length).trim()){const before=head.slice(0,head.length-line.length).replace(/\n$/,'');noteSetBlocks([...blocks.slice(0,i),...(before?[before]:[]),tail.replace(/^\n/,'').replace(/^\s{0,3}>\s?/gm,''),...blocks.slice(i+1)],i+(before?1:0),0);return}t.value=head+'\n> '+tail;t.setSelectionRange?.(a+3,a+3);t.oninput();return}
  if(type==='heading'&&!a){noteSetBlocks([...blocks.slice(0,i),'',...blocks.slice(i)],i+1,0);return}
  noteSetBlocks([...blocks.slice(0,i),head.replace(/\s+$/,''),tail.replace(/^\s+/,''),...blocks.slice(i+1)],i+1,0);return
 }
 if(e.key==='Backspace'&&a===0&&b===0){
  const prefix=v.match(/^(#{1,6}\s+|\s{0,3}>\s?|\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/)?.[0];
  if(prefix&&type!=='paragraph'){e.preventDefault();t.value=v.slice(prefix.length);t.oninput();t.setSelectionRange?.(0,0);return}
  if(i===0)return;e.preventDefault();const prev=blocks[i-1];
  if(runtime.noteLineType(prev)==='hr'){noteSetBlocks([...blocks.slice(0,i-1),...blocks.slice(i)],i-1,0);return}
  const glue=!prev.trim()||!v?'':['code','math','list','quote','table'].includes(runtime.noteLineType(prev))?'\n':'';noteSetBlocks([...blocks.slice(0,i-1),prev+glue+v,...blocks.slice(i+1)],i-1,prev.length+glue.length);return
 }
 if((e.key==='ArrowUp'||e.key==='ArrowLeft')&&a===0&&b===0&&i>0){e.preventDefault();activateNoteBlock(i-1);return}
 if((e.key==='ArrowDown'||e.key==='ArrowRight')&&a===v.length&&b===v.length&&!e.shiftKey){if(i<blocks.length-1){e.preventDefault();activateNoteBlock(i+1,0)}else if(e.key==='ArrowDown'&&v.trim()){e.preventDefault();runtime.noteDraft.blocks.push('');activateNoteBlock(i+1,0)}}
}
function cacheNoteDraft(draft){
 if(!draft||runtime.session.expired||draft.owner!==runtime.session.user?.id||draft.epoch!==runtime.session.epoch)return;
 try{
  const key='knowhow-note-draft:'+draft.owner;
  if(draft.dirty||(runtime.noteSaving&&draft.attempted&&draft.body!==draft.attempted.body))sessionStorage.setItem(key,JSON.stringify({base:draft.base,isNew:draft.isNew,body:draft.body,attempted:draft.attempted}));
  else sessionStorage.removeItem(key);
 }catch{if(draft.dirty)runtime.notify('浏览器无法暂存笔记；请保持页面打开',true)}
}
function restoreNoteDraft(){
 if(runtime.noteDraft||!runtime.session.user?.id)return;
 try{
  const record=JSON.parse(sessionStorage.getItem('knowhow-note-draft:'+runtime.session.user.id));
  if(!record?.base?.id||typeof record.body!=='string')return;
  const saved=runtime.workspace.data.notes?.find(note=>note.id===record.base.id);
  const committed=noteRecordSame(saved,record.attempted);
  openNoteDraft(committed?saved:record.base,!committed&&record.isNew);
  const draft=runtime.noteDraft;draft.body=record.body;openNoteDraftBlocks();
  draft.dirty=draft.body!==saved?.body;
  if(!draft.dirty){cacheNoteDraft(draft);return}
  if(!committed&&(saved?!noteRecordSame(saved,record.base):!draft.isNew)){
   draft.conflict=true;draft.error='云端版本已变化，本地草稿已恢复';
  }else runtime.noteTimer=setTimeout(()=>saveNote(),800);
 }catch{}
}
async function retryOfflineNote(){
 const draft=runtime.noteDraft;
 if(!draft?.offlineRetry||draft.refreshing||runtime.noteSaving||runtime.session.expired||draft.epoch!==runtime.session.epoch)return;
 if(!await refreshNoteConflict(draft)||draft!==runtime.noteDraft)return;
 const saved=runtime.workspace.data.notes?.find(n=>n.id===draft.id);
 draft.offlineRetry=false;
 if(draft.dirty&&(noteRecordSame(saved,draft.base)||(draft.isNew&&!saved))){
  draft.error='';draft.conflict=false;await saveNote();
 }
 cacheNoteDraft(draft);
}
function noteChanged(sourceBody){if(!runtime.noteDraft)return;runtime.noteDraft.body=typeof sourceBody==='string'?sourceBody:runtime.noteSource?(runtime.noteDraft.blocks[0]??''):runtime.noteJoin(runtime.noteDraft.blocks);runtime.noteDraft.dirty=runtime.noteDraft.body!==(runtime.noteDraft.isNew?'':runtime.noteDraft.base.body);runtime.noteDraft.generation++;cacheNoteDraft(runtime.noteDraft);if(!runtime.noteDraft.conflict&&!runtime.noteDraft.needsRefresh)runtime.noteDraft.error='';noteStatus();drawNoteItems();drawNoteOutline();const wt=runtime.$('#noteWindowTitle');if(wt)wt.textContent=runtime.noteTitle(runtime.noteDraft.body);globalThis.clearTimeout?.(runtime.noteTimer);if(runtime.noteDraft.dirty&&!noteComposing())runtime.noteTimer=setTimeout(()=>saveNote(),800)}
function noteRecordSame(a,b){return Boolean(a&&b)&&['id','body','createdAt','updatedAt'].every(key=>a[key]===b[key])}
async function saveNote(){
 const draft=runtime.noteDraft;if(noteComposing(draft))return false;
 if(!draft||!draft.dirty||draft.error||draft.needsRefresh||runtime.session.expired||!runtime.workspace.data||draft.owner!==runtime.session.user?.id||draft.epoch!==runtime.session.epoch)return !draft?.dirty&&!draft?.error;
 if(runtime.workspace.busy||runtime.noteSaving){globalThis.clearTimeout?.(runtime.noteTimer);runtime.noteTimer=setTimeout(()=>saveNote(),300);return false}
 const notes=runtime.workspace.data.notes||[],current=notes.find(n=>n.id===draft.id);
 if(!current&&!draft.isNew){draft.error='这篇笔记已在其他页面删除，正文仍保留在这里';draft.conflict=true;noteStatus();return false}
 if(current&&!noteRecordSame(current,draft.base)){draft.error='这篇笔记已在其他页面修改，你的输入仍保留';draft.conflict=true;noteStatus();return false}
 const now=new Date().toISOString(),sent={id:draft.id,body:draft.body,createdAt:current?.createdAt||draft.base.createdAt||now,updatedAt:now},owner=runtime.session.user?.id,epoch=runtime.session.epoch;
 draft.attempted=sent;cacheNoteDraft(draft);
 runtime.noteSaving=true;runtime.lock(true);noteStatus();
 try{
  const baseRevision=runtime.workspace.revision;
  const result=await runtime.api('/api/notes',{method:'PATCH',body:JSON.stringify({note:sent,base:draft.isNew?null:draft.base,revision:baseRevision})});
  if(runtime.session.expired||runtime.session.user?.id!==owner||runtime.session.epoch!==epoch)return false;
  if(!Number.isSafeInteger(result.revision)||result.revision<baseRevision)throw Error('保存响应版本无效');
  if(result.state){
   if(result.revision>=runtime.workspace.revision){
    if(!runtime.workspaceResponseCanAdvance(result))throw Error('保存结果待核实');
    runtime.workspace.data=result.state;runtime.workspace.revision=result.revision;
   }
  }else{
   if(result.revision!==baseRevision+1||!noteRecordSame(result.note,sent))throw Error('保存结果待核实');
   if(runtime.workspace.revision===baseRevision){
    runtime.workspace.data={...runtime.workspace.data,notes:[result.note,...(runtime.workspace.data.notes||[]).filter(note=>note.id!==draft.id)]};
    runtime.workspace.revision=result.revision;
   }
  }
  const saved=(runtime.workspace.data.notes||[]).find(note=>note.id===draft.id);
  if(!noteRecordSame(saved,sent))throw Error('保存结果待核实');
  draft.base=runtime.clone(saved);draft.isNew=false;draft.dirty=draft.body!==saved.body;draft.attempted=null;draft.offlineRetry=false;cacheNoteDraft(draft);return true}
 catch(error){if(runtime.session.expired||runtime.session.user?.id!==owner||runtime.session.epoch!==epoch)return false;draft.error='保存结果待核实，输入已保留';draft.needsRefresh=true;draft.conflict=false;if(error.status===409)await refreshNoteConflict(draft,owner);else if(error.networkFailure||globalThis.navigator?.onLine===false){draft.offlineRetry=true;draft.error='保存失败，草稿已保留；联网后重试';setTimeout(()=>{if(runtime.noteDraft===draft)void retryOfflineNote()},5000)}return false}
 finally{runtime.noteSaving=false;runtime.lock(false);if(runtime.noteDraft===draft){noteStatus();renderNoteList();globalThis.clearTimeout?.(runtime.noteTimer);if(draft.dirty&&!draft.error&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&!noteComposing(draft))runtime.noteTimer=setTimeout(()=>saveNote(),800)}}
}
async function refreshNoteConflict(draft,owner=draft.owner){
 if(draft.refreshing||runtime.session.expired||runtime.session.user?.id!==owner||runtime.noteDraft!==draft||draft.epoch!==runtime.session.epoch)return false;draft.refreshing=true;const epoch=runtime.session.epoch;
 try{const fresh=await runtime.api('/api/state',{method:'GET',cache:'no-store'});if(runtime.session.expired||runtime.session.user?.id!==owner||runtime.noteDraft!==draft||epoch!==runtime.session.epoch)return false;if(!runtime.workspaceResponseCanAdvance(fresh))throw Error('云端读回不完整');runtime.workspace.data=fresh.state;runtime.workspace.revision=fresh.revision;draft.needsRefresh=false;const saved=(runtime.workspace.data.notes||[]).find(n=>n.id===draft.id);
  if(draft.attempted&&noteRecordSame(saved,draft.attempted)){draft.base=runtime.clone(saved);draft.isNew=false;draft.dirty=draft.body!==saved.body;draft.error='';draft.conflict=false;draft.attempted=null}
  else{draft.conflict=true;draft.error=saved?noteRecordSame(saved,draft.base)?'尚未保存，输入已保留':'云端版本已更新，你的输入仍保留。请选择要保留的版本':draft.isNew?'尚未保存，输入已保留':'这篇笔记已在其他页面删除，正文仍保留在这里'}return true
 }catch(error){if(!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.noteDraft===draft&&epoch===runtime.session.epoch){draft.needsRefresh=true;draft.conflict=false;draft.error='无法核对云端版本，输入仍保留。请重试核对'}return false}finally{draft.refreshing=false;if(runtime.noteDraft===draft)noteStatus()}
}
function keepMyNote(){const draft=runtime.noteDraft;if(!draft||draft.needsRefresh||runtime.session.expired||draft.owner!==runtime.session.user?.id)return;const current=(runtime.workspace.data.notes||[]).find(n=>n.id===draft.id);if(current)draft.base=runtime.clone(current);else draft.isNew=true;draft.error='';draft.conflict=false;draft.dirty=true;saveNote()}
async function loadCloudNote(){
 const draft=runtime.noteDraft;if(!draft||draft.needsRefresh||runtime.session.expired||draft.owner!==runtime.session.user?.id)return;
 const generation=draft.generation,epoch=runtime.session.epoch;
 const accepted=await runtime.promptDialog({title:'载入云端版本',message:'当前输入将被云端版本替换。',confirmLabel:'载入',destructive:true});
 if(!accepted||runtime.noteDraft!==draft||draft.generation!==generation||runtime.session.expired||runtime.session.epoch!==epoch)return;
 const current=(runtime.workspace.data.notes||[]).find(n=>n.id===draft.id);
 draft.dirty=false;cacheNoteDraft(draft);if(current)openNoteDraft(current);else runtime.noteDraft=null;runtime.render();
}
function noteStatus(){
 const box=runtime.$('#noteStatus'),d=runtime.noteDraft;if(!box||!d)return;
 const actions=[],add=(label,run)=>actions.push({label,run:()=>{if(runtime.noteDraft===d&&!runtime.session.expired&&d.owner===runtime.session.user?.id&&d.epoch===runtime.session.epoch)run()}});
 if(d.error&&d.needsRefresh)add('重试核对',()=>refreshNoteConflict(d));
 else if(d.error&&d.conflict){add('保留我的版本',keepMyNote);add('载入云端版本',loadCloudNote)}
 else if(d.error)add('重试',()=>{d.error='';saveNote()});
 runtime.mountNoteStatus(box,{text:d.error||(runtime.noteSaving?'保存中…':d.dirty?'未保存':d.isNew?'输入后自动保存':'已保存'),error:Boolean(d.error),count:runtime.noteWords(d.body),actions});
}
function noteEntries(){const saved=(runtime.workspace.data?.notes||[]).map(n=>n.id===runtime.noteDraft?.id?{...n,body:runtime.noteDraft.body}:n);if(runtime.noteDraft&&(runtime.noteDraft.isNew||runtime.noteDraft.dirty||runtime.noteDraft.error)&&!saved.some(n=>n.id===runtime.noteDraft.id))saved.unshift({id:runtime.noteDraft.id,body:runtime.noteDraft.body,updatedAt:runtime.noteDraft.base.updatedAt});return saved.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))}
function renderNoteList(){
 const box=runtime.$('#notesPanel');if(!box)return;if(runtime.modeOf(runtime.route.view)!=='notes'||!runtime.workspace.data){closeNoteMenu();box.replaceChildren();delete box.dataset.noteSideTab;return}
 const existing=box.querySelector(runtime.noteSideTab==='outline'?'#noteOutline':'#noteItems');if(box.dataset.noteSideTab===runtime.noteSideTab&&existing){if(runtime.noteSideTab==='outline')drawNoteOutline();else drawNoteItems();return}
 closeNoteMenu();box.replaceChildren();box.dataset.noteSideTab=runtime.noteSideTab;
 const tabs=runtime.el('div','note-side-tabs');tabs.setAttribute('role','tablist');for(const [id,label] of [['files','文件'],['outline','大纲']]){const t=runtime.btn(label,()=>{runtime.noteSideTab=id;renderNoteList()},'note-side-tab'+(runtime.noteSideTab===id?' active':''));t.setAttribute('role','tab');t.setAttribute('aria-selected',String(runtime.noteSideTab===id));tabs.append(t)}
 box.append(tabs);
 if(runtime.noteSideTab==='outline'){const outline=runtime.el('div','note-outline');outline.id='noteOutline';outline.setAttribute('role','navigation');outline.setAttribute('aria-label','大纲');box.append(outline);drawNoteOutline();return}
 const search=runtime.el('input','note-search');search.type='search';search.placeholder='搜索笔记';search.setAttribute('aria-label','搜索笔记');search.value=runtime.noteQuery;search.oninput=()=>{runtime.noteQuery=search.value;drawNoteItems()};
 const items=runtime.el('div','note-items');items.id='noteItems';
 const add=runtime.btn('',newNote,'note-new');add.id='newNote';const icon=runtime.el('span','row-icon');icon.innerHTML=runtime.icons.add;runtime.append(add,icon,runtime.el('span','','新建笔记'));
 runtime.append(box,search,items,add);drawNoteItems()
}
function noteHeadings(){return (runtime.noteDraft?.blocks||[]).map((b,i)=>{const m=b.match(/^(#{1,6})\s+(.+)$/);return m&&{level:m[1].length,text:runtime.notePlain('# '+m[2])||'无标题',index:i}}).filter(Boolean)}
function scrollToNoteBlock(i){const node=[...(runtime.$('#notePage')?.children||[])].find(c=>c.dataset?.block===String(i));node?.scrollIntoView?.({block:'start',behavior:'smooth'});runtime.noteOutlineActive=i;drawNoteOutline();window.closeMobileSidebar?.()}
function drawNoteOutline(){
 const box=runtime.$('#noteOutline');if(!box)return;const heads=noteHeadings(),signature=JSON.stringify([runtime.noteDraft?.id,heads,runtime.noteOutlineActive,[...runtime.noteOutlineCollapsed]]);if(box.noteSignature===signature)return;box.noteSignature=signature;const focused=document.activeElement,focusKey=box.contains(focused)?focused.dataset.noteOutlineControl:null,scrollTop=box.scrollTop;box.replaceChildren();
 if(!heads.length)return;
 const min=Math.min(...heads.map(h=>h.level));let hideBelow=Infinity;
 heads.forEach((h,k)=>{
  if(h.level>hideBelow)return;hideBelow=Infinity;
  const key=(runtime.noteDraft?.id||'')+':'+h.index+':'+h.level+':'+h.text,parent=heads[k+1]?.level>h.level,collapsed=parent&&runtime.noteOutlineCollapsed.has(key);
  const row=runtime.el('div','note-outline-row'+(h.index===runtime.noteOutlineActive?' active':''));if(row.style)row.style.paddingLeft=((h.level-min)*16)+'px';
  if(parent){const toggle=runtime.btn('',()=>{collapsed?runtime.noteOutlineCollapsed.delete(key):runtime.noteOutlineCollapsed.add(key);drawNoteOutline()},'note-outline-toggle'+(collapsed?' collapsed':''));toggle.setAttribute('aria-label',(collapsed?'展开 ':'折叠 ')+h.text);toggle.setAttribute('aria-expanded',String(!collapsed));toggle.dataset.noteOutlineControl='toggle:'+h.index;row.append(toggle)}else row.append(runtime.el('span','note-outline-spacer'));
  const item=runtime.btn(h.text,()=>scrollToNoteBlock(h.index),'note-outline-item note-outline-h'+h.level);item.title=h.text;item.dataset.noteOutlineControl='item:'+h.index;if(h.index===runtime.noteOutlineActive)item.setAttribute('aria-current','location');row.append(item);box.append(row);
  if(collapsed)hideBelow=h.level
 });box.scrollTop=scrollTop;if(focusKey&&document.activeElement===document.body)[...box.querySelectorAll('button')].find(button=>button.dataset.noteOutlineControl===focusKey)?.focus({preventScroll:true})
}
function noteScrollSpy(){if(runtime.route.view!=='notes'||runtime.noteSideTab!=='outline'||!runtime.noteDraft)return;let current=-1;for(const c of runtime.$('#notePage')?.children||[]){if(c.dataset?.block===undefined||!/^h[1-6]$/i.test(c.tagName||''))continue;if(c.getBoundingClientRect().top<=90)current=Number(c.dataset.block);else break}if(current!==runtime.noteOutlineActive){runtime.noteOutlineActive=current;drawNoteOutline()}}
function drawNoteItems(){
 const box=runtime.$('#noteItems');if(!box)return;const needle=runtime.noteQuery.trim().toLocaleLowerCase(),entries=noteEntries().filter(n=>!needle||n.body.toLocaleLowerCase().includes(needle)),focused=document.activeElement,hadFocus=box.contains(focused),scrollTop=box.scrollTop;
 box.oncontextmenu=e=>{e.preventDefault();openNoteMenu(e,null,null)};
 const old=new Map([...box.children].filter(node=>node.dataset?.noteId).map(node=>[node.dataset.noteId,node]));
 if(!entries.length){const message=needle?'没有匹配的笔记':'还没有笔记';if(box.firstChild?.textContent!==message||box.children.length!==1||box.firstChild?.dataset?.noteId)box.replaceChildren(runtime.el('p','hint',message));if(hadFocus&&!focused.isConnected)runtime.$('#notesPanel .note-search')?.focus({preventScroll:true});return}
 let previous=null;const live=new Set();
 for(const n of entries){let row=old.get(n.id);if(!row){row=runtime.btn('',()=>switchNote(n.id),'note-item');row.dataset.noteId=n.id}live.add(row);row.classList.toggle('active',n.id===runtime.noteDraft?.id);row.setAttribute('aria-current',n.id===runtime.noteDraft?.id?'page':'false');
  if(row.noteBody!==n.body||row.noteDate!==n.updatedAt||row.noteQuery!==runtime.noteQuery){row.noteBody=n.body;row.noteDate=n.updatedAt;row.noteQuery=runtime.noteQuery;const title=runtime.noteTitle(n.body),snippet=String(n.body).split('\n').filter(l=>l.trim()&&!runtime.noteFence.test(l)&&!/^\s*\|?\s*:?-{3,}/.test(l)).slice(1).map(runtime.notePlain).join(' ').replace(/\s*\|\s*/g,' ').trim().slice(0,90);const terms=runtime.oneSearchPhrase(runtime.noteQuery),hit=runtime.searchHitSnippet(runtime.hiddenSearchTerms(terms,title),title,n.body);row.title=title;row.replaceChildren(runtime.hitEl('span','note-item-title',title,terms),runtime.el('span','note-item-date',n.updatedAt?new Date(n.updatedAt).toLocaleDateString('zh-CN'):'未保存'));if(hit||snippet)row.append(runtime.hitEl('span','note-item-snippet',hit||snippet,terms))}
  row.oncontextmenu=e=>{e.preventDefault();e.stopPropagation?.();openNoteMenu(e,n,row)};const expected=previous?previous.nextSibling:box.firstChild;if(expected!==row){if(typeof box.moveBefore==='function'&&row.parentNode===box)box.moveBefore(row,expected);else box.insertBefore(row,expected)}previous=row;
 }
 for(const node of [...box.children])if(!live.has(node))node.remove();box.scrollTop=scrollTop;if(hadFocus&&focused.isConnected&&document.activeElement===document.body)focused.focus({preventScroll:true})
}
function closeNoteMenu(){if(!runtime.noteMenu)return;runtime.noteMenu.host?.classList?.remove?.('menu-open');runtime.noteMenu.node.remove?.();document.removeEventListener?.('mousedown',runtime.noteMenu.outside,true);const restore=runtime.noteMenu.restore;runtime.noteMenu=null;restore?.()}
function noteBody(n){return n.id===runtime.noteDraft?.id?runtime.noteDraft.body:n.body}
function noteMenuItem(label,fn,{disabled=false,danger=false,hint='',checked}={}){const b=runtime.btn('',()=>{closeNoteMenu();fn()},'note-context-item'+(danger?' danger':'')+(checked?' checked':''));b.setAttribute('role',checked===undefined?'menuitem':'menuitemradio');if(checked!==undefined)b.setAttribute('aria-checked',String(checked));b.onmousedown=e=>e.preventDefault?.();runtime.append(b,runtime.el('span','',label),(hint||checked)&&runtime.el('span','note-context-hint',checked?'✓':hint));if(disabled){b.disabled=true;b.dataset.uiDisabled='true'}return b}
function noteMenuSep(){const d=runtime.el('div','note-context-separator');d.setAttribute('role','separator');return d}
function noteSubMenu(label,rows){const group=runtime.el('div','note-context-group'),sub=runtime.el('div','note-context-menu note-context-submenu'),b=runtime.btn('',()=>openNoteSub(group),'note-context-item has-sub');sub.setAttribute('role','menu');sub.setAttribute('aria-label',label);b.setAttribute('role','menuitem');b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');b.onmousedown=e=>e.preventDefault?.();runtime.append(b,runtime.el('span','',label),runtime.el('span','note-context-arrow','›'));b.noteSub=sub;sub.noteGroup=group;runtime.append(sub,...rows.filter(Boolean));runtime.append(group,b,sub);group.onmouseenter=()=>openNoteSub(group);group.onmouseleave=()=>closeNoteSub(group);return group}
function noteMenuRows(box){return [...box.children].map(c=>/\bnote-context-group\b/.test(c.className)?c.children[0]:c).filter(c=>c.tagName?.toLowerCase()==='button'&&!c.disabled)}
function openNoteSub(group){const root=runtime.noteMenu?.node;if(!root)return;for(const g of root.children)if(g!==group&&/\bopen\b/.test(g.className))closeNoteSub(g);group.classList?.add?.('open');group.children[0].setAttribute('aria-expanded','true');const sub=group.children[1];if(!sub.style)return;sub.style.top='';const r=sub.getBoundingClientRect?.(),vh=globalThis.innerHeight||800;if(r)sub.style.top=(-6+Math.max(8-r.top,Math.min(0,vh-8-r.bottom)))+'px'}
function closeNoteSub(group){group.classList?.remove?.('open');group.children[0]?.setAttribute?.('aria-expanded','false')}
function showNoteMenu(menu,e,anchor,extra={}){
 document.body.append(menu);
 const box=anchor?.getBoundingClientRect?.(),x=e.clientX||box?.left||0,y=e.clientY||box?.bottom||0,w=menu.offsetWidth||220,h=menu.offsetHeight||260,vw=globalThis.innerWidth||1280,vh=globalThis.innerHeight||800;
 if(menu.style){menu.style.left=Math.max(8,Math.min(x,vw-w-8))+'px';menu.style.top=Math.max(8,Math.min(y,vh-h-8))+'px'}
 if(Math.min(x,vw-w-8)+w*2+8>vw)menu.classList?.add?.('flip');
 const outside=ev=>{if(!menu.contains?.(ev.target))closeNoteMenu()};runtime.noteMenu={node:menu,outside,...extra};document.addEventListener?.('mousedown',outside,true);
 menu.onkeydown=ev=>{
  const open=[...menu.children].find(g=>/\bopen\b/.test(g.className)),level=open&&open.children[1].contains?.(document.activeElement)?open.children[1]:menu,items=noteMenuRows(level),at=items.indexOf(document.activeElement),cur=items[at];
  if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){ev.preventDefault();items[(at+(ev.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus?.()}
  else if(cur?.noteSub&&['ArrowRight','Enter',' '].includes(ev.key)){ev.preventDefault();openNoteSub(cur.noteSub.noteGroup);noteMenuRows(cur.noteSub)[0]?.focus?.()}
  else if(level!==menu&&(ev.key==='ArrowLeft'||ev.key==='Escape')){ev.preventDefault();closeNoteSub(open);open.children[0].focus?.()}
  else if(ev.key==='Escape'){ev.preventDefault();closeNoteMenu();extra.host?.focus?.()}
  else if(ev.key==='Tab')closeNoteMenu()
 };
 noteMenuRows(menu)[0]?.focus?.()
}
function openNoteMenu(e,n,host){
 closeNoteMenu();const menu=runtime.el('div','note-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label',n?'笔记操作：'+runtime.noteTitle(noteBody(n)):'笔记操作');
 const item=noteMenuItem,sep=noteMenuSep,empty=n&&!noteBody(n).trim(),unsaved=n&&n.id===runtime.noteDraft?.id&&runtime.noteDraft.isNew&&!runtime.noteDraft.dirty;
 if(n)runtime.append(menu,item('打开',()=>switchNote(n.id),{disabled:n.id===runtime.noteDraft?.id}),sep());
 menu.append(item('新建笔记',newNote));
 if(n)runtime.append(menu,item('创建副本',()=>duplicateNote(n),{disabled:empty}),sep(),item('复制 Markdown',()=>copyNoteText(n),{disabled:empty}),item('导出为 .md 文件',()=>exportNoteFile(n),{disabled:empty}),sep(),item(unsaved?'丢弃空白笔记':'删除',()=>deleteNote(n),{danger:true}));
 host?.classList?.add?.('menu-open');showNoteMenu(menu,e,host,{host})
}
function noteBlockKind(src){const first=src.split('\n')[0],type=runtime.noteLineType(first);if(type==='heading')return 'h'+first.match(/^#+/)[0].length;if(type==='list'){const m=first.match(runtime.noteListLine);return m[3]?'task':/\d/.test(m[2])?'ol':'ul'}return type==='paragraph'?'p':type}
function noteBlockText(src){const kind=noteBlockKind(src);let lines=src.split('\n');if(kind==='code'||kind==='math'){lines=lines.slice(1);if(lines.length&&(kind==='code'?runtime.noteFenceEnd(lines.at(-1),runtime.noteFenceStart(src.split('\n')[0])):/^\$\$\s*$/.test(lines.at(-1))))lines.pop()}else if(kind==='hr')lines=[''];else if(/^h/.test(kind))lines=lines.map(l=>l.replace(/^#{1,6}\s*/,''));else if(kind==='quote')lines=lines.map(l=>l.replace(/^\s{0,3}>\s?/,''));else if(['ul','ol','task'].includes(kind))lines=lines.map(l=>l.replace(runtime.noteListLine,''));return lines.length?lines:['']}
function noteFormatBlock(src,kind){if(noteBlockKind(src)===kind)kind='p';const lines=noteBlockText(src),text=lines.join('\n');
 if(/^h[1-6]$/.test(kind))return '#'.repeat(Number(kind[1]))+' '+lines.map(l=>l.trim()).filter(Boolean).join(' ');
 if(kind==='quote')return lines.map(l=>'> '+l).join('\n');
 if(kind==='ul'||kind==='ol'||kind==='task')return lines.map((l,k)=>(kind==='ol'?k+1+'. ':kind==='task'?'- [ ] ':'- ')+l).join('\n');
 if(kind==='code'){const size=text.split('\n').reduce((max,line)=>Math.max(max,(/^ {0,3}(`+)[ \t]*$/.exec(line)?.[1].length||0)+1),3),marker='`'.repeat(size);return marker+'\n'+text+'\n'+marker}
 if(kind==='math')return '$$\n'+text+'\n$$';
 return text}
function setNoteBlockKind(i,kind){if(!runtime.noteDraft||noteComposing()||runtime.noteSource||i<0)return;const k=normalizeNoteBlocks(i),blocks=[...runtime.noteDraft.blocks],v=noteFormatBlock(blocks[k],kind);blocks[k]=v;const end=noteBlockKind(v),closing=end==='code'?(runtime.noteFenceStart(v.split('\n')[0])?.marker.length||3)+1:end==='math'?3:0;noteSetBlocks(blocks,k,v.length-closing)}
function insertNoteBlock(i,kind){if(!runtime.noteDraft||noteComposing()||runtime.noteSource)return;const [tpl,caret]=runtime.noteTemplates[kind],k=normalizeNoteBlocks(i),blocks=[...runtime.noteDraft.blocks];let at;if(k>=0&&!blocks[k].trim()){blocks[k]=tpl;at=k}else{at=k<0?blocks.length:k+1;blocks.splice(at,0,tpl)}if(kind==='hr'){blocks.splice(at+1,0,'');noteSetBlocks(blocks,at+1,0)}else noteSetBlocks(blocks,at,caret)}
function noteEditText(t,a,b,text){if(!noteEditorCurrent(runtime.noteDraft,t)||noteComposing())return;t.focus?.();t.setSelectionRange?.(a,b);if(document.execCommand?.(text?'insertText':'delete',false,text))return;t.value=t.value.slice(0,a)+text+t.value.slice(b);t.setSelectionRange?.(a+text.length,a+text.length);t.oninput?.()}
function noteClipboard(kind,t,a,b){
 const draft=runtime.noteDraft;if(!t||!noteEditorCurrent(draft,t)||noteComposing(draft))return;
 const value=t.value,selected=value.slice(a,b),current=()=>noteEditorCurrent(draft,t)&&!noteComposing(draft)&&t.value===value&&t.selectionStart===a&&t.selectionEnd===b;
 const apply=text=>{if(current())noteEditText(t,a,b,text);else if(runtime.noteDraft===draft&&draft.owner===runtime.session.user?.id&&draft.epoch===runtime.session.epoch&&!runtime.session.expired)runtime.notify('正文或选区已变化，请重新操作',true)};
 if(kind==='paste')return Promise.resolve().then(()=>navigator.clipboard.readText()).then(apply,()=>{if(noteEditorCurrent(draft,t))runtime.notify('浏览器未允许读取剪贴板，请按 '+runtime.noteMod+'V 粘贴',true)});
 return Promise.resolve().then(()=>navigator.clipboard.writeText(selected)).then(()=>{if(kind==='cut')apply('')},()=>{if(noteEditorCurrent(draft,t))runtime.notify('无法访问剪贴板，请按 '+runtime.noteMod+(kind==='cut'?'X':'C'),true)})
}
function openNoteEditMenu(e){
 if(!runtime.noteDraft||noteComposing())return;e.preventDefault?.();closeNoteMenu();
 const t=runtime.noteInput,a=t?.selectionStart??0,b=t?.selectionEnd??0,i=runtime.noteSource?-1:runtime.noteDraft.active,src=i>=0?runtime.noteDraft.blocks[i]:'',kind=i>=0?noteBlockKind(src):'',item=noteMenuItem,sep=noteMenuSep,noSel=!t||a===b;
 const menu=runtime.el('div','note-context-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label','编辑');
 runtime.append(menu,item('剪切',()=>noteClipboard('cut',t,a,b),{disabled:noSel,hint:runtime.noteMod+'X'}),item('复制',()=>noteClipboard('copy',t,a,b),{disabled:noSel,hint:runtime.noteMod+'C'}),item('粘贴',()=>noteClipboard('paste',t,a,b),{disabled:!t,hint:runtime.noteMod+'V'}),sep());
 if(!runtime.noteSource){
  const para=(label,k)=>item(label,()=>setNoteBlockKind(i,k),{disabled:i<0||kind==='table',checked:kind===k}),wrap=(label,args,hint)=>item(label,()=>noteWrap(t,...args),{disabled:!t,hint}),ins=(label,k)=>item(label,()=>insertNoteBlock(i,k));
  runtime.append(menu,
   noteSubMenu('段落',[para('正文','p'),sep(),...[1,2,3,4,5,6].map(n=>para(['一','二','三','四','五','六'][n-1]+'级标题','h'+n)),sep(),para('引用','quote'),para('无序列表','ul'),para('有序列表','ol'),para('任务列表','task'),sep(),para('代码块','code'),para('公式块','math')]),
   noteSubMenu('格式',[wrap('加粗',['**'],runtime.noteMod+'B'),wrap('斜体',['*'],runtime.noteMod+'I'),wrap('删除线',['~~'],runtime.noteMod+'Shift+X'),wrap('行内代码',['`'],runtime.noteMod+'E'),wrap('链接',['[','](https://)','链接文字'],runtime.noteMod+'K')]),
   noteSubMenu('插入',[ins('表格','table'),ins('代码块','code'),ins('公式块','math'),ins('分隔线','hr')]),
   sep());
 }
 menu.append(item('源代码模式',toggleNoteSource,{checked:runtime.noteSource,hint:runtime.noteSource?'':runtime.noteMod+'/'}));
 showNoteMenu(menu,e,t,{editor:true,restore:()=>{if(t&&runtime.noteInput===t){t.focus?.();t.setSelectionRange?.(a,b)}}})
}
function copyNoteText(n){Promise.resolve().then(()=>navigator.clipboard.writeText(noteBody(n))).then(()=>runtime.notify('已复制 Markdown'),()=>runtime.notify('无法复制，请在源代码模式中手动复制',true))}
function exportNoteFile(n){const body=noteBody(n),name=runtime.noteTitle(body).replace(/[\\/:*?"<>|\s]+/g,' ').trim().slice(0,60)||'笔记',url=URL.createObjectURL(new Blob([body],{type:'text/markdown;charset=utf-8'})),a=runtime.el('a');a.href=url;a.download=name+'.md';document.body.append(a);a.click();a.remove?.();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function duplicateNote(n){const body=noteBody(n),draft=runtime.noteDraft,owner=runtime.session.user?.id,generation=draft?.generation;if(!body.trim()||!await flushNote())return;if(runtime.session.expired||runtime.session.user?.id!==owner||runtime.noteDraft!==draft)return;if(draft&&(draft.generation!==generation||draft.dirty||draft.error)){runtime.notify('笔记仍有新输入，请保存后再创建副本',true);return}const now=new Date().toISOString();openNoteDraft({id:runtime.uid(),body:'',createdAt:now,updatedAt:now},true);runtime.noteDraft.blocks=runtime.noteBlocks(body);runtime.noteSource=false;runtime.route.view='notes';runtime.render();noteChanged(body);runtime.notify('已创建副本')}
async function deleteNote(n){
 if(runtime.workspace.busy||runtime.noteSaving){runtime.notify('正在保存，请稍后再删除',true);return}
 const initialDraft=runtime.noteDraft,generation=initialDraft?.generation,epoch=runtime.session.epoch,revision=runtime.workspace.revision;
 const isDraft=n.id===initialDraft?.id,saved=(runtime.workspace.data.notes||[]).some(x=>x.id===n.id);
 const current=()=>runtime.noteDraft===initialDraft&&initialDraft?.generation===generation&&runtime.session.epoch===epoch&&!runtime.session.expired&&!runtime.workspace.busy&&!runtime.noteSaving&&runtime.workspace.revision===revision;
 const linked=(runtime.workspace.data.topics||[]).filter(topic=>topic.canvasNoteId===n.id).length;
 if(saved||initialDraft?.dirty){
  const accepted=await runtime.promptDialog({title:saved?'删除笔记':'丢弃草稿',message:saved?'删除“'+runtime.noteTitle(noteBody(n))+'”？'+(linked?' '+linked+' 张白板卡片将失去关联。':''):'这篇笔记尚未保存。',confirmLabel:saved?'删除':'丢弃',destructive:true});
  if(!accepted||!current())return;
 }
 if(isDraft&&!saved){globalThis.clearTimeout?.(runtime.noteTimer);initialDraft.dirty=false;cacheNoteDraft(initialDraft);runtime.noteDraft=null;runtime.activeNoteId=null;runtime.render();return}
 const draft=isDraft?initialDraft:null;if(draft){globalThis.clearTimeout?.(runtime.noteTimer);runtime.noteDraft=null;runtime.activeNoteId=null}
 const next=runtime.clone(runtime.workspace.data);next.notes=(next.notes||[]).filter(x=>x.id!==n.id);
 const removed=await runtime.mutate(next,'已删除笔记');if(draft){if(removed){draft.dirty=false;cacheNoteDraft(draft)}else if(runtime.session.epoch===epoch&&!runtime.session.expired){runtime.noteDraft=draft;runtime.activeNoteId=draft.id;runtime.render()}}
}
async function flushNote(){const draft=runtime.noteDraft;if(!draft)return true;globalThis.clearTimeout?.(runtime.noteTimer);if(draft.error){runtime.notify('当前笔记未保存：'+draft.error,true);return false}if(draft.dirty)await saveNote();if(draft.error)runtime.notify('当前笔记未保存：'+draft.error,true);return runtime.noteDraft===draft&&!draft.dirty&&!draft.error&&!runtime.session.expired&&draft.owner===runtime.session.user?.id}
async function switchNote(id,{render=true}={}){
 const token=++noteSwitchGeneration,owner=runtime.session.user?.id,epoch=runtime.session.epoch,view=runtime.route.view,draft=runtime.noteDraft;
 const current=()=>token===noteSwitchGeneration&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch&&runtime.route.view===view&&runtime.noteDraft===draft;
 if(!current()||!runtime.workspace.data)return false;
 if(id===draft?.id){window.closeMobileSidebar?.();return true}
 if(!await flushNote()||!current())return false;
 const note=(runtime.workspace.data.notes||[]).find(note=>note.id===id&&!note.deletedAt);if(!note)return false;
 openNoteDraft(note);runtime.noteSource=false;if(render)runtime.render();return true;
}
async function newNote(){if(!runtime.workspace.data||runtime.session.expired)return;if(runtime.route.view!=='notes')runtime.route.view='notes';if(runtime.noteDraft?.isNew&&!runtime.noteDraft.dirty){runtime.noteDraft.active=0;runtime.render();return}if(!await flushNote())return;const now=new Date().toISOString();openNoteDraft({id:runtime.uid(),body:'',createdAt:now,updatedAt:now},true);runtime.noteDraft.active=0;runtime.noteSource=false;runtime.render()}
function toggleNoteSource(){if(!runtime.noteDraft||noteComposing())return;if(runtime.noteSource){runtime.noteSource=false;openNoteDraftBlocks()}else{runtime.noteDraft.blocks=[runtime.noteDraft.body];runtime.noteDraft.active=-1;runtime.noteSource=true}runtime.render()}
function openNoteDraftBlocks(){runtime.noteDraft.blocks=runtime.noteBlocks(runtime.noteDraft.body);if(!runtime.noteDraft.blocks.length)runtime.noteDraft.blocks=[''];runtime.noteDraft.active=-1}
return {openNoteDraft,normalizeNoteBlocks,activateNoteBlock,leaveNoteBlock,noteSetBlocks,noteCaretFromPoint,noteBlockClass,fitNoteInput,noteComposing,noteEditorCurrent,bindNoteComposition,renderNoteBody,noteWrap,noteShortcut,noteKey,cacheNoteDraft,restoreNoteDraft,retryOfflineNote,noteChanged,noteRecordSame,saveNote,refreshNoteConflict,keepMyNote,loadCloudNote,noteStatus,noteEntries,renderNoteList,noteHeadings,scrollToNoteBlock,drawNoteOutline,noteScrollSpy,drawNoteItems,closeNoteMenu,noteBody,noteMenuItem,noteMenuSep,noteSubMenu,noteMenuRows,openNoteSub,closeNoteSub,showNoteMenu,openNoteMenu,noteBlockKind,noteBlockText,noteFormatBlock,setNoteBlockKind,insertNoteBlock,noteEditText,noteClipboard,openNoteEditMenu,copyNoteText,exportNoteFile,duplicateNote,deleteNote,flushNote,switchNote,newNote,toggleNoteSource,openNoteDraftBlocks};
}
