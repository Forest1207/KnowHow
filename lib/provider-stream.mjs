import {withSignal,readResponseText} from './response-lifecycle.mjs';
const fail=message=>{throw Object.assign(Error(message),{status:502})};
export function visibleDraft(text){
 let s=String(text).replace(/<think\b[^>]*>[\s\S]*?(?:<\/think\s*>|$)/gi,'');
 const meta=s.search(/<(?:citation_mentions|followups)\b/i);if(meta>=0)s=s.slice(0,meta);
 const tail=s.lastIndexOf('<');if(tail>=0&&!s.slice(tail).includes('>'))s=s.slice(0,tail);
 if(/^\s*(?:\{|```json)/i.test(s))return '';
 return s.replace(/```(?:xml|html|json|text)?\s*$/i,'').trimStart();
}
export async function readChatStream(response,{signal,onText=async()=>{},maxBytes=512000}={}){
 if(!response.headers.get('content-type')?.includes('text/event-stream'))return JSON.parse(await readResponseText(response,{maxBytes,signal}));
 if(!response.body)fail('模型未返回流式正文');
 const reader=response.body.getReader(),decoder=new TextDecoder(),calls=new Map();let pending='',content='',finish=null,model='',bytes=0,doneSignal=false;
 async function event(block){const data=block.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');if(!data)return;if(data==='[DONE]'){doneSignal=true;return}let v;try{v=JSON.parse(data)}catch{fail('模型流式响应格式无效')};if(v.error)fail('模型流式生成失败');model=v.model||model;const choice=v.choices?.find(c=>(c.index??0)===0);if(!choice)return;
 const d=choice.delta||{};if(typeof d.content==='string'){content+=d.content;if(content.length>64000)fail('模型回答超过长度上限');}
 if(d.tool_calls?.length&&!calls.size)await onText('');
 for(const call of d.tool_calls||[]){if(!Number.isInteger(call.index)||call.index<0||call.index>7)fail('模型工具调用序号无效');const old=calls.get(call.index)||{id:'',type:'function',function:{name:'',arguments:''}};if(call.id)old.id=call.id;if(call.type)old.type=call.type;if(call.function?.name)old.function.name+=call.function.name;if(call.function?.arguments)old.function.arguments+=call.function.arguments;calls.set(call.index,old)}
 if(typeof d.content==='string'&&!calls.size)await onText(content);
 if(choice.finish_reason)finish=choice.finish_reason;
 }
 try{while(true){const r=await withSignal(reader.read(),signal);if(r.done)break;bytes+=r.value.byteLength;if(bytes>maxBytes)fail('模型流式响应过大');pending+=decoder.decode(r.value,{stream:true});pending=pending.replace(/\r\n/g,'\n');let cut;while((cut=pending.indexOf('\n\n'))>=0){const block=pending.slice(0,cut);pending=pending.slice(cut+2);await event(block)}}pending+=decoder.decode();if(pending.trim())await event(pending);if(!doneSignal||!finish)fail('模型连接中断，已保留部分回答');return {model,choices:[{finish_reason:finish,message:{content,...(calls.size?{tool_calls:[...calls].sort((a,b)=>a[0]-b[0]).map(x=>x[1])}:{})}}]};
 }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
}
