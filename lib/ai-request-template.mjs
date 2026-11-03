import {fixedRules} from './ai-template.mjs';
export const requestTemplateVersion='api-request-v1';
export const maxRequestTemplateChars=30000;
const fail=m=>{throw Object.assign(new Error(m),{status:400})};
const endpoints=new WeakMap();
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
export function curlRequest(endpoint,body){return `curl ${quote(endpoint)} \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer {{api_key}}' \\\n  -d ${quote(JSON.stringify(body,null,2))}`}
export const defaultRequestText=curlRequest('{{endpoint}}',{model:'{{model}}',messages:[{role:'system',content:'{{system}}'},{role:'user',content:'{{content}}'}],max_tokens:4000,thinking:'{{thinking}}',stream:false});
// A tokenizer, never a shell interpreter. Quotes only group literal arguments.
function tokens(text){let out=[],value='',quoteChar=null,started=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoteChar){if(c===quoteChar){quoteChar=null}else if(c==='\\'&&quoteChar==='"'){if(++i>=text.length)fail('cURL 引号或转义不完整');value+=text[i]}else value+=c;started=true;continue}if(c==='\\'){if(++i>=text.length)fail('cURL 转义不完整');if(text[i]==='\n')continue;value+=text[i];started=true}else if(c==='"'||c==="'"){quoteChar=c;started=true}else if(/\s/.test(c)){if(started){out.push(value);value='';started=false}}else{value+=c;started=true}}if(quoteChar)fail('cURL 引号未闭合');if(started)out.push(value);return out}
export function parseRequestText(text){
 if(typeof text!=='string'||!text.trim()||text.length>maxRequestTemplateChars)fail('请求模板不能为空，最多 30000 字符');
 const args=tokens(text);if(args.shift()!=='curl')fail('请求模板须以 curl 开头');let endpoint,body,method;const headers=[];
 while(args.length){const arg=args.shift();if(['-X','--request','-H','--header','-d','--data','--data-raw'].includes(arg)){if(!args.length)fail('cURL 参数缺少值：'+arg);const val=args.shift();if(['-X','--request'].includes(arg)){if(method)fail('请求方法重复');method=val}else if(['-H','--header'].includes(arg))headers.push(val);else{if(body!==undefined)fail('只能填写一个请求体');body=val}}else if(!endpoint&&!arg.startsWith('-'))endpoint=arg;else fail('不支持的 cURL 参数：'+arg)}
 if(endpoint!=='{{endpoint}}'&&!(typeof endpoint==='string'&&/^https:\/\/[^\s]+$/.test(endpoint)))fail('地址须使用 {{endpoint}} 或当前服务的完整 HTTPS 请求地址');if(method&&method!=='POST')fail('解析仅支持 POST');
 if(headers.length!==2||!headers.some(h=>/^content-type:\s*application\/json$/i.test(h))||!headers.some(h=>/^authorization:\s*Bearer \{\{api_key\}\}$/i.test(h)))fail('请求头仅支持 Content-Type: application/json 和 Authorization: Bearer {{api_key}}');
 let value;try{value=JSON.parse(body)}catch{fail('请求体须为有效 JSON')};validateBody(value);endpoints.set(value,endpoint);return value;
}
function validateBody(b){
 if(!b||typeof b!=='object'||Array.isArray(b))fail('请求体须为 JSON 对象');
 const allowed=['model','messages','max_tokens','stream','thinking','reasoning_effort','temperature','top_p','response_format'];for(const k of Object.keys(b))if(!allowed.includes(k))fail('暂不支持请求字段：'+k);
 if(typeof b.model!=='string'||!b.model.trim()||b.model.length>200||/[\x00-\x1f\x7f]/.test(b.model)|| (b.model.includes('{{')&&b.model!=='{{model}}'))fail('model 须填写模型名称或 {{model}}');
 if(!Number.isInteger(b.max_tokens)||b.max_tokens<1||b.max_tokens>16000)fail('max_tokens 须为 1–16000 的整数');if(b.stream!==false)fail('当前仅支持 stream: false');
 if(b.thinking!==undefined&&b.thinking!=='{{thinking}}'&&(!b.thinking||Object.keys(b.thinking).length!==1||!['enabled','disabled'].includes(b.thinking.type)))fail('thinking 须为 {{thinking}}、{"type":"enabled"} 或 {"type":"disabled"}');
 if(b.reasoning_effort!==undefined&&!['low','medium','high'].includes(b.reasoning_effort))fail('reasoning_effort 须为 low、medium 或 high');
 for(const [key,max] of [['temperature',2],['top_p',1]])if(b[key]!==undefined&&(typeof b[key]!=='number'||!Number.isFinite(b[key])||b[key]<0||b[key]>max))fail(key+' 超出范围');
 if(b.response_format!==undefined&&(!b.response_format||Object.keys(b.response_format).length!==1||!['json_object','text'].includes(b.response_format.type)))fail('response_format 仅支持 json_object 或 text');
 if(!Array.isArray(b.messages)||!b.messages.length||b.messages.length>20)fail('messages 须为 1–20 条消息');let contentCount=0;
 for(const m of b.messages){if(!m||typeof m!=='object'||Object.keys(m).some(k=>!['role','content'].includes(k))||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')fail('消息须包含 role 和文字 content');if(m.content==='{{content}}'){if(m.role!=='user')fail('{{content}} 仅能作为 user 消息');contentCount++}else if(m.content==='{{system}}'){if(m.role!=='system')fail('{{system}} 仅能作为 system 消息')}else if(m.content.includes('{{'))fail('消息变量须独占 content，仅支持 {{content}} 和 {{system}}')}
 if(contentCount!==1)fail('必须保留且仅保留一个 user 消息 content: {{content}}，用于注入文章与附件');
}
export function validateRequestSetting(s){if(!s||s.version!==requestTemplateVersion||Object.keys(s).some(k=>!['version','text'].includes(k)))fail('请求模板设置无效');parseRequestText(s.text);return {version:requestTemplateVersion,text:s.text}}
export function changeRequestTemplate(state,b){if(b.action==='reset'){delete state.aiRequestTemplate;return}if(b.action!=='save')fail('请选择保存或恢复默认');state.aiRequestTemplate=validateRequestSetting({version:requestTemplateVersion,text:b.text})}
export async function describeRequestTemplate(state,revision){const setting=state.aiRequestTemplate===undefined?null:validateRequestSetting(state.aiRequestTemplate),text=setting?.text??defaultRequestText;const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(requestTemplateVersion+'\n'+text));return {revision,text,defaultText:defaultRequestText,version:requestTemplateVersion,source:setting?'custom':'default',maxChars:maxRequestTemplateChars,hash:Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')}}
export function buildRequestBody(template,provider,prompt,images=[]){const b=parseRequestText(template?.text??defaultRequestText);const endpoint=endpoints.get(b);if(endpoint!=='{{endpoint}}'&&endpoint!==provider.base_url+'/chat/completions')fail('模板地址与当前 AI 服务不一致；请使用 {{endpoint}}，或先在 AI 服务中修改地址并重新配置密钥');if(b.model==='{{model}}')b.model=provider.model;b.messages=b.messages.map(m=>({...m,content:m.content==='{{system}}'?fixedRules.system:m.content==='{{content}}'?(images.length?[{type:'text',text:prompt},...images]:prompt):m.content}));if(b.thinking==='{{thinking}}'){if(new URL(provider.base_url).origin==='https://api.deepseek.com')b.thinking={type:'disabled'};else delete b.thinking}return b}
export function requestPreview(template,provider,prompt,images=[]){const body=buildRequestBody(template,provider,prompt,images.map((image,index)=>({type:'image_url',image_url:{url:`[附件图片 ${index+1}：${image.mimeType}；发送时注入已核验字节]`}})));return {requestProvider:{id:provider.id,baseUrl:provider.base_url,model:provider.model},requestPreview:curlRequest(provider.base_url+'/chat/completions',body),requestLimits:{model:body.model,maxTokens:body.max_tokens,thinking:body.thinking?.type??'服务默认',reasoningEffort:body.reasoning_effort??null},requestTemplateHash:template.hash}}
