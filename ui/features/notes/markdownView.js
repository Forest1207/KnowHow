// Explicit runtime ports keep this component independently testable.
export function createMarkdownViewController(runtime){
function noteLink(label,href,nodes){
 if(href.startsWith('knowhow-source:')){
  const link=runtime.el('a','note-link');runtime.append(link,...nodes);link.href='#';link.title='定位 PDF 原文';
  link.onmousedown=e=>e.stopPropagation();
  link.onclick=e=>{
   e.preventDefault();e.stopPropagation();
   try{
    const {id,page,indices,rects}=JSON.parse(decodeURIComponent(href.slice(15)));
    const file=runtime.findReaderAttachment(id);
    if(!file)throw Error('原附件已移除');
    if(!Number.isSafeInteger(page)||page<1)throw Error('原文页码无效');
    const anchor={page};
    if(Array.isArray(indices))anchor.indices=indices.filter(i=>Number.isSafeInteger(i)&&i>=0);
    if(Array.isArray(rects))anchor.rects=rects.filter(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite));
    void runtime.previewAttachment(file,anchor);
   }catch(error){runtime.notify(error.message,true)}
  };
  return link;
 }
const a=runtime.el('a','note-link');runtime.append(a,...nodes);const safe=runtime.safeURL(href);if(safe){a.href=safe;a.target='_blank';a.rel='noopener noreferrer';a.title=safe+'（Ctrl/⌘ + 点击打开）';a.onclick=e=>{if(!(e.ctrlKey||e.metaKey))e.preventDefault()}}else a.className='note-link note-link-invalid';return a}
function noteImage(alt,href){
 const safe=runtime.safeURL(href);if(!safe)return noteLink(alt,href,['🖼 '+(alt||'图片')]);
 const normalized=safe.startsWith('http://')?'https://'+safe.slice(7):safe,wrap=runtime.el('span','note-image-wrap'),img=runtime.el('img','note-image');
 img.src=normalized;img.alt=alt||'';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
 const fallback=noteLink(alt,normalized,['🖼 '+(alt||'图片')]);fallback.classList?.add?.('note-image-fallback');fallback.hidden=true;
 img.onerror=()=>{img.hidden=true;fallback.hidden=false};
 wrap.append(img,fallback);return wrap
}
function noteInline(text){
 const out=[];let buffer='',i=0;const flush=()=>{if(buffer){out.push(buffer);buffer=''}},s=String(text??'');
 const rules=[
  [/^\\([\\`*_~=\[\]()#>!|+\-.])/,m=>m[1]],
  [/^(`+)([\s\S]*?[^`])\1(?!`)/,m=>runtime.el('code','',m[2].replace(/^ (.*) $/,'$1'))],
  [/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/,m=>noteImage(m[1],m[2])],
  [/^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/,m=>noteLink(m[1],m[2],noteInline(m[1]))],
  [/^<(https?:\/\/[^>\s]+)>/,m=>noteLink(m[1],m[1],[m[1]])],
  [/^https?:\/\/[^\s<>()]+[^\s<>().,;:!?，。；：！？）」』]/,m=>noteLink(m[0],m[0],[m[0]])],
  [/^(\*\*|__)(?=\S)([\s\S]*?\S)\1/,m=>runtime.append(runtime.el('strong'),...noteInline(m[2]))],
  [/^~~(?=\S)([\s\S]*?\S)~~/,m=>runtime.append(runtime.el('del'),...noteInline(m[1]))],
  [/^==(?=\S)([\s\S]*?\S)==/,m=>runtime.append(runtime.el('mark'),...noteInline(m[1]))],
  [/^\*(?=\S)([\s\S]*?\S)\*/,m=>runtime.append(runtime.el('em'),...noteInline(m[1]))],
  [/^_(?=\S)([\s\S]*?\S)_(?![A-Za-z0-9])/,m=>runtime.append(runtime.el('em'),...noteInline(m[1]))]
 ];
 while(i<s.length){
  const rest=s.slice(i);let hit=null;
  if(s[i]==='_'&&/[A-Za-z0-9]/.test(s[i-1]||'')){buffer+=s[i++];continue}
  if('\\`*_~=[!<h'.includes(s[i]))for(const [re,make] of rules){const m=rest.match(re);if(m){hit=[m[0].length,make(m)];break}}
  if(hit){flush();typeof hit[1]==='string'?buffer+=hit[1]:out.push(hit[1]);i+=hit[0]}else buffer+=s[i++]
 }
 flush();return out
}
function noteLines(text){const out=[];String(text).split('\n').forEach((line,i)=>{if(i)out.push(runtime.el('br'));out.push(...noteInline(line))});return out}
function noteTable(src){
 const rows=src.split('\n').map(r=>r.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(c=>c.trim().replace(/\\\|/g,'|')));
 if(rows.length<2||!rows[1].every(c=>/^:?-{1,}:?$/.test(c)))return null;
 const align=rows[1].map(c=>c.startsWith(':')&&c.endsWith(':')?'center':c.endsWith(':')?'right':''),table=runtime.el('table','note-table'),head=runtime.el('thead'),body=runtime.el('tbody');
 const row=(cells,tag)=>{const tr=runtime.el('tr');align.forEach((a,i)=>{const cell=runtime.append(runtime.el(tag),...noteInline(cells[i]??''));if(a)cell.style&&(cell.style.textAlign=a);tr.append(cell)});return tr};
 head.append(row(rows[0],'th'));rows.slice(2).forEach(r=>body.append(row(r,'td')));runtime.append(table,head,body);return table
}
function noteList(src,index){
 const root={indent:-1,list:null,item:null},stack=[root];let lineNo=0;
 for(const line of src.split('\n')){
  const m=line.match(runtime.noteListLine),at=lineNo++;
  if(!m){const host=stack.at(-1).item;if(host)host.append(runtime.el('br'),...noteInline(line.trim()));continue}
  const indent=m[1].replace(/\t/g,'  ').length,ordered=/\d/.test(m[2]);
  while(stack.length>1&&indent<stack.at(-1).indent)stack.pop();
  let level=stack.at(-1);
  if(level===root||indent>level.indent){const list=runtime.el(ordered?'ol':'ul','note-list');if(ordered&&parseInt(m[2])!==1)list.setAttribute('start',String(parseInt(m[2])));(level.item||(level===root?null:level.item))?.append(list);level={indent,list,item:null};if(stack.length===1)root.list=list;stack.push(level)}
  const li=runtime.el('li'),task=m[3];
  if(task){li.className='note-task';const box=runtime.el('input');box.type='checkbox';box.checked=/x/i.test(task);box.setAttribute('aria-label','完成状态');if(index<0)box.disabled=true;box.onmousedown=e=>e.stopPropagation();box.onclick=e=>{e.stopPropagation();toggleNoteTask(index,at)};li.append(box)}
  li.append(...noteInline(line.slice(m[0].length)));level.list.append(li);level.item=li
 }
 return root.list||runtime.el('ul','note-list')
}
function toggleNoteTask(index,line){if(!runtime.noteDraft||runtime.noteComposing()||index<0||typeof runtime.noteDraft.blocks[index]!=='string')return;const lines=runtime.noteDraft.blocks[index].split('\n');lines[line]=lines[line].replace(/\[( |x|X)\]/,m=>m==='[ ]'?'[x]':'[ ]');runtime.noteDraft.blocks[index]=lines.join('\n');runtime.noteChanged();runtime.renderNoteBody()}
function noteBlockView(src,index){
 const type=runtime.noteLineType(src.split('\n')[0]);let node;
 if(!src.trim()){node=runtime.el('p','note-empty-line');node.append(runtime.el('br'))}
 else if(type==='heading'){const m=src.match(/^(#{1,6})\s*(.*)$/);node=runtime.append(runtime.el('h'+m[1].length),...noteInline(m[2].replace(/\s+#+\s*$/,'')))}
 else if(type==='hr')node=runtime.el('hr');
 else if(type==='code'||type==='math'){const lines=src.split('\n'),fence=lines[0],closed=lines.length>1&&(type==='math'?/^\$\$\s*$/.test(lines.at(-1)):runtime.noteFenceEnd(lines.at(-1),runtime.noteFenceStart(fence)));node=runtime.el('pre',type==='math'?'note-code note-math':'note-code');const lang=type==='code'?runtime.noteFenceStart(fence).info:'公式';if(lang)node.append(runtime.el('span','note-code-lang',lang));node.append(runtime.el('code','',lines.slice(1,closed?-1:undefined).join('\n')))}
 else if(type==='quote'){node=runtime.el('blockquote');runtime.noteBlocks(src.split('\n').map(l=>l.replace(/^\s{0,3}>\s?/,'')).join('\n')).forEach(b=>node.append(noteBlockView(b,-1)))}
 else if(type==='list')node=noteList(src,index);
 else if(type==='table')node=noteTable(src)||runtime.append(runtime.el('p'),...noteLines(src));
 else node=runtime.append(runtime.el('p'),...noteLines(src));
 return node
}
return {noteLink,noteImage,noteInline,noteLines,noteTable,noteList,toggleNoteTask,noteBlockView};
}
