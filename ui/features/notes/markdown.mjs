export const noteFence=/^ {0,3}(`{3,}|~{3,})(.*)$/,noteListLine=/^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/;
export function noteFenceStart(line){const match=String(line||'').match(noteFence);return match&&!(match[1][0]==='`'&&match[2].includes('`'))?{marker:match[1],info:match[2].trim()}:null}
export function noteFenceEnd(line,opening){const match=/^ {0,3}(`+|~+)[ \t]*$/.exec(String(line||''));return Boolean(opening&&match&&match[1][0]===opening.marker[0]&&match[1].length>=opening.marker.length)}
export function noteLineType(line){if(noteFenceStart(line))return 'code';if(/^\$\$\s*$/.test(line))return 'math';if(/^#{1,6}(\s|$)/.test(line))return 'heading';if(/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line))return 'hr';if(/^\s{0,3}>/.test(line))return 'quote';if(noteListLine.test(line))return 'list';if(/^\s*\|/.test(line))return 'table';return 'paragraph'}
export function noteBlocks(text){
 const lines=String(text??'').replace(/\r\n?/g,'\n').split('\n'),blocks=[];let i=0;
 while(i<lines.length){
  const line=lines[i],type=noteLineType(line);if(!line.trim()){i++;continue}
  const start=i;
  if(type==='code'||type==='math'){const close=type==='code'?noteFenceStart(line):'$$';i++;while(i<lines.length&&!(type==='code'?noteFenceEnd(lines[i],close):/^\$\$\s*$/.test(lines[i])))i++;i=Math.min(i+1,lines.length)}
  else if(type==='heading'||type==='hr')i++;
  else if(type==='quote'||type==='table')while(i<lines.length&&lines[i].trim()&&noteLineType(lines[i])===type)i++;
  else if(type==='list')while(i<lines.length&&lines[i].trim()&&(noteLineType(lines[i])==='list'||/^\s+\S/.test(lines[i])))i++;
  else{i++;while(i<lines.length&&lines[i].trim()&&noteLineType(lines[i])==='paragraph')i++}
  blocks.push(lines.slice(start,i).join('\n'))
 }
 return blocks
}
export const noteJoin=blocks=>blocks.filter(b=>b.trim()).join('\n\n');
export function notePlain(line){return String(line||'').replace(/^#{1,6}\s+|^\s*>\s*|^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/,'').replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/\*\*|~~|==|`|\*|(?<![A-Za-z0-9])__?|__?(?![A-Za-z0-9])/g,'').trim()}
export function noteTitle(body){const line=String(body||'').split('\n').find(l=>l.trim()&&!noteFence.test(l))||'';return notePlain(line).slice(0,60)||'无标题笔记'}
export function noteWords(body){const text=String(body||'').replace(/```[^\n]*|[#>*_~`|=\-\[\]()!]/g,' ');return (text.match(/[㐀-鿿豈-﫿]/g)||[]).length+(text.replace(/[㐀-鿿豈-﫿]/g,' ').match(/[A-Za-z0-9À-ɏ]+/g)||[]).length}
