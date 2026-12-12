import {readChatStream,visibleDraft} from './provider-stream.mjs';
import {buildRequestBody} from './ai-request-template.mjs';
import {requestDeadline, fetchWithSignal, readResponseText, cancelResponse} from './response-lifecycle.mjs';
import { isIP } from 'node:net';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
// Shared by the provider boundary and dialogue handler. This accepts only a complete
// JSON object (optionally one whole JSON fence), never repaired/truncated model output.
export function normalizeToolArguments(value) {
  const inputType = typeof value === 'string' ? 'string' : value && typeof value === 'object' && !Array.isArray(value) ? 'object' : 'other';
  const diagnostic = {inputType, length: typeof value === 'string' ? value.length : null, wrapper: 'none'};
  const reject = (code, position) => {
    if (Number.isSafeInteger(position) && position >= 0) diagnostic.position = position;
    throw Object.assign(new Error(code === 'invalid_json' ? '检索参数不是完整的 JSON 对象' : code === 'too_large' ? '检索参数超出大小限制' : '检索参数结构无效'), {status: 502, code, diagnostic});
  };
  let args = value;
  if (inputType === 'string') {
    if (value.length > 32000) reject('too_large');
    let encoded = value.trim();
    const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(encoded);
    if (fenced) { encoded = fenced[1].trim(); diagnostic.wrapper = 'json_fence'; }
    try { args = JSON.parse(encoded); }
    catch (error) { const position = /\bposition (\d+)\b/.exec(error.message)?.[1]; reject('invalid_json', position === undefined ? undefined : Number(position)); }
  } else if (inputType !== 'object') reject('invalid_shape');
  if (!args || typeof args !== 'object' || Array.isArray(args)) reject('invalid_shape');
  let nodes = 0;
  const validJSON = (node, depth = 0) => {
    if (++nodes > 4000 || depth > 16) return false;
    if (node === null || typeof node === 'string' || typeof node === 'boolean') return true;
    if (typeof node === 'number') return Number.isFinite(node);
    if (!node || typeof node !== 'object' || ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(node))) return false;
    return Object.entries(node).every(([key, item]) => !['__proto__', 'prototype', 'constructor'].includes(key) && validJSON(item, depth + 1));
  };
  let valid = false;
  try { valid = validJSON(args); } catch { /* Non-JSON accessors must not leak their exception text. */ }
  if (!valid) reject('invalid_shape');
  let encoded;
  try { encoded = JSON.stringify(args); } catch { reject('invalid_shape'); }
  diagnostic.length = encoded.length;
  if (encoded.length > 32000 || new TextEncoder().encode(encoded).byteLength > 64000) reject('too_large');
  return {args, encoded, diagnostic};
}

export function secureStorage(E){return typeof E.PKM_PROVIDER_ENCRYPTION_KEY==='string'&&/^[a-f0-9]{64}$/i.test(E.PKM_PROVIDER_ENCRYPTION_KEY)}
const bytes=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
async function key(E){if(!secureStorage(E))fail('安全密钥存储尚未启用，请先完成站点安全配置',503);return crypto.subtle.importKey('raw',bytes(E.PKM_PROVIDER_ENCRYPTION_KEY),'AES-GCM',false,['encrypt','decrypt'])}
export async function encrypt(E,owner,id,value){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(owner+'\0'+id)},await key(E),new TextEncoder().encode(value));return 'v1:'+hex(iv)+':'+hex(data)}
export async function decrypt(E,owner,id,value){try{const [version,iv,data]=value.split(':');if(version!=='v1')throw Error();return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:new TextEncoder().encode(owner+'\0'+id)},await key(E),bytes(data)))}catch{fail('无法读取此配置的密钥，请重新保存 API Key',503)}}
export function baseURL(value){if(typeof value!=='string'||value.length>500)fail('API 地址无效');let u;try{u=new URL(value)}catch{fail('API 地址无效')};if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||(u.port&&u.port!=='443'))fail('API 地址必须是无账号、参数的 HTTPS 公网地址（443 端口）');const h=u.hostname.toLowerCase();if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)||/(^|\.)(localhost|local|internal|home|lan|test|invalid|example|onion)$/.test(h)||h==='metadata.google.internal')fail('不允许本机、内网、IP 或元数据服务地址');u.pathname=u.pathname.replace(/\/+$/,'');if(/\/chat\/completions$/.test(u.pathname))fail('请填写 API 基础地址，不包含 /chat/completions');return u.href.replace(/\/$/,'')}
export function publicIP(s){if(typeof s!=='string'||!isIP(s))return false;if(s.includes(':')){const v=s.toLowerCase();return /^2[0-9a-f]{3}:/.test(v)&&!/^2001:(?:db8|0|10|20):/.test(v)}const p=s.split('.').map(Number);if(p.length!==4||p.some(x=>!Number.isInteger(x)||x<0||x>255))return false;return !(p[0]===0||p[0]===10||p[0]===127||p[0]>=224||(p[0]===169&&p[1]===254)||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&(p[1]===168||p[1]===0||p[1]===2))||(p[0]===100&&p[1]>=64&&p[1]<=127)||(p[0]===198&&(p[1]===18||p[1]===19||p[1]===51))||(p[0]===203&&p[1]===0&&p[2]===113))}
const dnsResolvers = [
  'https://cloudflare-dns.com/dns-query',
  'https://dns.google/resolve',
];
async function resolvePublicFamily(host, type, fetcher, diagnostics) {
  for (const resolver of dnsResolvers) {
    const observation = {resolver: resolver === dnsResolvers[0] ? 'cloudflare' : 'google', family: type, reason: 'request_setup'};
    const deadline = requestDeadline(5000);
    try {
      const signal = deadline.signal;
      observation.reason = 'fetch';
      const response = await fetchWithSignal(fetcher, resolver + '?name=' + encodeURIComponent(host) + '&type=' + type, {
        headers: { accept: 'application/dns-json' },
        redirect: 'manual',
        signal,
      });
      observation.httpStatus = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : 0;
      observation.reason = 'http';
      if (!response.ok) {
        cancelResponse(response);
        throw Error('DNS transport failed');
      }
      observation.reason = 'json';
      const data = JSON.parse(await readResponseText(response, {maxBytes: 64 * 1024, signal}));
      observation.reason = 'schema';
      if (Number.isInteger(data?.Status) && data.Status >= 0 && data.Status <= 15) observation.dnsStatus = data.Status;
      if (!data || typeof data !== 'object' || !Number.isInteger(data.Status) || data.TC === true ||
          (data.Answer !== undefined && !Array.isArray(data.Answer))) throw Error('Invalid DNS response');
      if (data.Status === 3) {observation.reason = 'nxdomain';fail('API 地址没有可用的公网解析', 400);}
      if (data.Status !== 0) {observation.reason = 'dns_status';throw Error('DNS resolver failed');}
      let found = false;
      for (const answer of data.Answer || []) {
        if (answer?.type !== 1 && answer?.type !== 28) continue;
        if (typeof answer.data !== 'string' || !publicIP(answer.data)) {
          observation.reason = 'unsafe_address';
          fail('API 地址解析到非公网地址，已拒绝', 400);
        }
        found = true;
      }
      const normalize = name => typeof name === 'string' ? name.toLowerCase().replace(/\.$/, '') : '';
      const records = data.Answer || [];
      const names = new Set([host]);
      let current = host;
      for (let depth = 0; depth < 16; depth++) {
        const aliases = records.filter(record => record?.type === 5 && normalize(record.name) === current);
        if (!aliases.length) break;
        if (aliases.length !== 1) throw Error('Ambiguous CNAME');
        const target = normalize(aliases[0].data);
        if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(target) || names.has(target)) throw Error('Invalid CNAME');
        names.add(target);
        current = target;
        if (depth === 15) throw Error('CNAME chain too long');
      }
      for (const record of records) {
        if (!record || ![1, 5, 28].includes(record.type) || !names.has(normalize(record.name))) throw Error('Unrelated DNS answer');
        if (record.type === 1 && isIP(record.data) !== 4 || record.type === 28 && isIP(record.data) !== 6) throw Error('Invalid address family');
      }
      observation.reason = found ? 'public_address' : 'no_address';
      return found;
    } catch (error) {
      observation.exception = ['Error','TypeError','SyntaxError','TimeoutError','AbortError','RangeError'].includes(error?.name) ? error.name : 'Other';
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') observation.reason = 'timeout';
      if (error.status) throw error;
    } finally {
      deadline.dispose();
      diagnostics?.push(observation);
    }
  }
  fail('公网 DNS 验证暂时不可用，请稍后重试', 503);
}
export async function checkPublic(base, fetcher = fetch, diagnostics) {
  const host = new URL(baseURL(base)).hostname;
  const results = await Promise.allSettled(['A', 'AAAA'].map(type => resolvePublicFamily(host, type, fetcher, diagnostics)));
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
  if (errors.length) throw errors.find(error => error.status === 400) || errors[0];
  if (!results.some(result => result.value)) fail('API 地址没有可用的公网解析');
}

export async function diagnosePublic(base, fetcher = fetch) {
  const attempts = [];
  try {
    await checkPublic(base, fetcher, attempts);
    return {version:1, ok:true, code:'dns_passed', attempts};
  } catch (error) {
    return {version:1, ok:false, code:error.status === 503 ? 'dns_unavailable' : 'dns_rejected', attempts};
  }
}
export async function diagnoseProvider(E, owner, id, fetcher = fetch) {
  if (typeof id !== 'string' || !id || id.length > 100) fail('配置 ID 无效');
  const row = await E.DB.prepare('SELECT base_url FROM ai_providers WHERE id=? AND owner=?').bind(id, owner).first();
  if (!row) fail('配置不存在', 404);
  return diagnosePublic(row.base_url, fetcher);
}

const metadata=r=>({id:r.id,name:r.name,baseUrl:r.base_url,model:r.model,protocol:r.protocol,hasKey:!!r.encrypted_key,active:!!r.active});
export async function listProviders(E,owner){const r=await E.DB.prepare('SELECT * FROM ai_providers WHERE owner=? ORDER BY created_at,id').bind(owner).all();return {providers:r.results.map(metadata),secureStorage:secureStorage(E)}}
export async function saveProvider(E,owner,b){if(!secureStorage(E))fail('安全密钥存储尚未启用，未保存任何密钥',503);const id=b.id||crypto.randomUUID();if(typeof id!=='string'||id.length>100)fail('配置 ID 无效');if(typeof b.name!=='string'||!b.name.trim()||b.name.length>80||typeof b.model!=='string'||!b.model.trim()||b.model.length>160||/[\x00-\x1f]/.test(b.model)||b.protocol!=='openai')fail('请填写有效配置名称、模型名和 OpenAI 兼容协议');const url=baseURL(b.baseUrl);const old=await E.DB.prepare('SELECT * FROM ai_providers WHERE id=? AND owner=?').bind(id,owner).first();if(b.id&&!old)fail('配置不存在',404);const count=await E.DB.prepare('SELECT COUNT(*) AS n FROM ai_providers WHERE owner=?').bind(owner).first();if(!old&&count.n>=20)fail('最多保存 20 个配置');let cipher=old?.encrypted_key;if(b.apiKey!==undefined&&b.apiKey!==''){if(typeof b.apiKey!=='string'||b.apiKey.length<8||b.apiKey.length>4096||/[\x00-\x20\x7f]/.test(b.apiKey))fail('API Key 格式无效');cipher=await encrypt(E,owner,id,b.apiKey)}else if(!old||old.base_url!==url)fail('新配置或更改地址时必须重新填写 API Key');await E.DB.prepare('INSERT INTO ai_providers(id,owner,name,base_url,model,protocol,encrypted_key,active,created_at) VALUES(?,?,?,?,?,?,?,0,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,base_url=excluded.base_url,model=excluded.model,protocol=excluded.protocol,encrypted_key=excluded.encrypted_key WHERE ai_providers.owner=excluded.owner').bind(id,owner,b.name.trim(),url,b.model.trim(),'openai',cipher,new Date().toISOString()).run();return listProviders(E,owner)}
export async function activateProvider(E,owner,id){const r=await E.DB.prepare('SELECT * FROM ai_providers WHERE id=? AND owner=?').bind(id,owner).first();if(!r)fail('配置不存在',404);await E.DB.prepare('UPDATE ai_providers SET active=CASE WHEN id=? THEN 1 ELSE 0 END WHERE owner=?').bind(id,owner).run();return listProviders(E,owner)}
const MAX_PREPARED_IMAGE_BYTES = 5 * 1024 * 1024;
function imageParts(images, row, test) {
  if (!Array.isArray(images) || images.length > 4) fail('图片附件数量无效');
  if (!images.length) return [];
  if (test) fail('连接测试不能发送附件');
  if (!['https://api.deepseek.com', 'https://api.deepseek.com/v1'].includes(row.base_url) || row.model !== 'deepseek-flash') {
    fail('当前服务或模型尚未验证图片附件能力；请使用 DeepSeek 官方 deepseek-flash，或移除图片后重新确认', 409);
  }
  let total = 0;
  return images.map(image => {
    if (!image || !['image/png', 'image/jpeg'].includes(image.mimeType) || typeof image.base64 !== 'string' ||
        !image.base64.length || image.base64.length > Math.ceil(MAX_PREPARED_IMAGE_BYTES / 3) * 4 ||
        image.base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(image.base64)) fail('图片附件数据无效');
    let binary;
    try { binary = atob(image.base64); } catch { fail('图片附件数据无效'); }
    if (btoa(binary) !== image.base64) fail('图片附件数据无效');
    total += binary.length;
    if (total > MAX_PREPARED_IMAGE_BYTES) fail('图片附件总大小超过 5 MiB 限制');
    const signature = image.mimeType === 'image/png' ? [137,80,78,71,13,10,26,10] : [255,216,255];
    if (!signature.every((value,index) => binary.charCodeAt(index) === value)) fail('图片附件内容与类型不匹配');
    return {type:'image_url', image_url:{url:'data:' + image.mimeType + ';base64,' + image.base64}};
  });
}
export async function invoke(E, owner, {id,confirmed,prompt,test=false,expectedProviderId,expectedBaseUrl,expectedModel,messages=/** @type {any} */(undefined),onText=/** @type {any} */(undefined),signal=/** @type {any} */(undefined),throttle=true,dialogue=false,tools=/** @type {any} */(undefined),toolChoice=/** @type {any} */(undefined)}, fetcher=fetch, preparedImages=[], requestTemplate) {
  if (confirmed !== true) fail('请先确认发送内容、目标服务及可能产生的费用');
  if (!secureStorage(E)) fail('安全密钥存储尚未启用',503);
  const r = id ? await E.DB.prepare('SELECT * FROM ai_providers WHERE id=? AND owner=?').bind(id,owner).first() : await E.DB.prepare('SELECT * FROM ai_providers WHERE owner=? AND active=1').bind(owner).first();
  if (!r) fail('请先在设置中保存并启用 AI 服务',409);
  if (r.id !== expectedProviderId || r.base_url !== expectedBaseUrl || r.model !== expectedModel) fail('服务配置已变化，请重新确认发送目标',409);
  const effectiveModel=test||messages?r.model:buildRequestBody(requestTemplate,r,prompt).model;
  const images = imageParts(preparedImages, {...r,model:effectiveModel}, test);
  const deepseek = new URL(r.base_url).origin === 'https://api.deepseek.com';
  const plainChat = dialogue && !tools?.length && messages?.every(m => m.role === 'user' || m.role === 'assistant');
  const requestBody = test ? null : messages ? {model:r.model,messages,stream:typeof onText==='function',...(deepseek&&!plainChat?(dialogue?{thinking:{type:'disabled'}}:{response_format:{type:'json_object'}}):{}),...(dialogue&&tools?.length?{tools,tool_choice:toolChoice||'auto',...(['https://api.deepseek.com','https://api.openai.com'].includes(new URL(r.base_url).origin)?{parallel_tool_calls:false}:{})}:{})} : buildRequestBody(requestTemplate,r,prompt,images);
  const now = Date.now();
  const reservation = await E.DB.prepare('UPDATE ai_providers SET last_call=? WHERE id=? AND owner=? AND (last_call IS NULL OR last_call<?)').bind(now,r.id,owner,throttle?now-15000:now+1).run();
  if (reservation.meta.changes !== 1) fail('请等待 15 秒再发起调用',429);
  await checkPublic(r.base_url,fetcher);
  const secret = await decrypt(E,owner,r.id,r.encrypted_key);
  let attemptCount = 0;
  try {
    for (;;) {
      attemptCount++;
      const deadline = requestDeadline(messages ? 90000 : 45000);
      let d;
      try {
        let response;
        try {
          response = await fetchWithSignal(fetcher, r.base_url + '/chat/completions', {
            method:'POST', redirect:'manual',
            headers:{'content-type':'application/json',authorization:'Bearer ' + secret},
            body:JSON.stringify(test ? {model:r.model,...(deepseek?{thinking:{type:'disabled'}}:{}),messages:[{role:'user',content:'Reply with OK.'}],max_tokens:deepseek?64:16,stream:false} : requestBody),
            signal:signal?AbortSignal.any([deadline.signal,signal]):deadline.signal,
          });
        } catch { fail(messages?'模型响应超时，尚未收到完整结果':'连接失败或超时；请求可能已到达服务商，请先检查用量再重试',502); }
        if (!response.ok) {
          cancelResponse(response);
          fail('服务返回 HTTP ' + response.status + '；请核对地址、模型、API Key 和额度',502);
        }
        try { const readSignal=signal?AbortSignal.any([deadline.signal,signal]):deadline.signal;d=typeof onText==='function'?await readChatStream(response,{signal:readSignal,onText:async text=>{await onText(visibleDraft(text.replaceAll(secret,'[密钥已隐藏]')))}}):JSON.parse(await readResponseText(response, {maxBytes: 512000, signal: readSignal})); }
        catch (error) { if(signal?.aborted)throw signal.reason;if(error.status)throw error;fail('服务返回的响应无效或过大',502); }
      } finally { deadline.dispose(); }
      if (messages && d?.choices?.[0]?.finish_reason === 'length') fail('模型回答达到长度上限，未收到完整结果',502);
      const message = d?.choices?.[0]?.message;
      const result = message?.content;
      const toolFailure = (code, detail, argumentDiagnostic) => {
        const finish = ['stop','tool_calls','length','content_filter','insufficient_system_resource'].includes(d?.choices?.[0]?.finish_reason) ? d.choices[0].finish_reason : 'other';
        console.warn(JSON.stringify({event:'model_tool_response_invalid',code,finish,callCount:Array.isArray(message?.tool_calls)?message.tool_calls.length:null,toolsAdvertised:Boolean(tools?.length),...(argumentDiagnostic?{argumentDiagnostic}:{})}));
        fail('模型工具调用未完成：'+detail,502);
      };
      if (dialogue && message?.tool_calls?.length) {
        if (!tools?.length) toolFailure('tools_disabled','当前回答阶段不允许再次检索');
        if (!Array.isArray(message.tool_calls) || message.tool_calls.length > 8) toolFailure('call_count','本轮检索请求过多');
        if (d.choices[0].finish_reason !== 'tool_calls') toolFailure('finish_reason','服务未确认工具调用已完整返回');
        const toolCalls = [], ids = new Map();
        for (const call of message.tool_calls) {
          if (call?.type !== 'function' || typeof call.id !== 'string' || !call.id || call.id.length > 200 ||
              !tools.some(tool => tool.function?.name === call.function?.name)) toolFailure('call_schema','工具名称或标识无效');
          let normalized;
          try { normalized = normalizeToolArguments(call.function?.arguments); }
          catch (error) { toolFailure('call_arguments_' + error.code, error.message, error.diagnostic); }
          const name=call.function.name, args=normalized.encoded.replaceAll(secret,'[密钥已隐藏]'), fingerprint=name+'\0'+args;
          if (ids.has(call.id)) {
            if (ids.get(call.id)!==fingerprint) toolFailure('duplicate_call_id','模型为不同检索请求使用了同一标识');
            continue;
          }
          ids.set(call.id,fingerprint);
          toolCalls.push({id:call.id,type:'function',function:{name,arguments:args}});
        }
        return {attemptCount,result:typeof result === 'string' ? result.replaceAll(secret,'[密钥已隐藏]') : '',toolCalls,provider:r.name,model:requestBody.model,at:new Date().toISOString()};
      }
      if (dialogue && d?.choices?.[0]?.finish_reason === 'tool_calls') toolFailure('missing_calls','服务未返回检索请求');
      // Retry only a confirmed complete blank JSON response, never an uncertain request.
      if (attemptCount === 1 && !test && messages && deepseek && requestBody.response_format?.type === 'json_object' &&
          d.choices?.[0]?.finish_reason === 'stop' && typeof result === 'string' && result.length <= 64000 && !result.trim()) continue;
      if (typeof result !== 'string' || !result.trim() || result.length > 64000) fail('服务没有返回有效文本',502);
      return {attemptCount,result:test ? '连接成功，已收到模型回复' : result.replaceAll(secret,'[密钥已隐藏]'),provider:r.name,model:test?r.model:requestBody.model,at:new Date().toISOString()};
    }
  } catch (error) {
    error.attemptCount = attemptCount;
    throw error;
  }
}

export async function activeProviderForPreview(E,owner){const r=await E.DB.prepare('SELECT id,base_url,model FROM ai_providers WHERE owner=? AND active=1').bind(owner).first();if(!r)fail('请先在设置中保存并启用 AI 服务',409);return r}
// Credentials for the operator's literature agent; the caller has the user's consent and the expected provider.
export async function providerCredentials(E,owner,{expectedProviderId,expectedBaseUrl,expectedModel},fetcher=fetch){
  if(!secureStorage(E))fail('安全密钥存储尚未启用',503);
  const r=await E.DB.prepare('SELECT * FROM ai_providers WHERE owner=? AND active=1').bind(owner).first();
  if(!r)fail('请先在设置中保存并启用 AI 服务',409);
  if(r.id!==expectedProviderId||r.base_url!==expectedBaseUrl||r.model!==expectedModel)fail('服务配置已变化，请重新确认发送目标',409);
  await checkPublic(r.base_url,fetcher);
  return {base_url:r.base_url,model:r.model,api_key:await decrypt(E,owner,r.id,r.encrypted_key)};
}
