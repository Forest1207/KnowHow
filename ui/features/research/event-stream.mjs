/** Incremental SSE framing, including CRLF split across network chunks. */
export function createEventDecoder(){
 const decoder=new TextDecoder();let buffer='',type='',id,data=[];
 function line(value,events){
  if(!value){if(data.length)events.push({type:type||'message',id,data:data.join('\n')});type='';id=undefined;data=[];return}
  if(value.startsWith(':'))return;
  const colon=value.indexOf(':'),field=colon<0?value:value.slice(0,colon);let content=colon<0?'':value.slice(colon+1);if(content.startsWith(' '))content=content.slice(1);
  if(field==='data')data.push(content);else if(field==='event')type=content;else if(field==='id'&&!content.includes('\0'))id=content;
 }
 function drain(final=false){const events=[];let at=0;
  for(let i=0;i<buffer.length;i++){const ch=buffer[i];if(ch!=='\r'&&ch!=='\n')continue;if(ch==='\r'&&i===buffer.length-1&&!final)break;line(buffer.slice(at,i),events);if(ch==='\r'&&buffer[i+1]==='\n')i++;at=i+1}
  buffer=buffer.slice(at);return events;
 }
 return {push(chunk){buffer+=decoder.decode(chunk,{stream:true});return drain()},finish(){buffer+=decoder.decode();return drain(true)}};
}
