import {checkPublic} from './providers.mjs';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const MAX_HOPS=5;
function pageURL(value){
 if(typeof value!=='string'||value.length>4096)fail('网址无效');
 let u;try{u=new URL(value)}catch{fail('网址无效')}
 if(u.protocol!=='https:'||u.username||u.password)fail('仅支持不含账号密码的 HTTPS 地址');
 const host=u.hostname.toLowerCase();
 if(!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)||/(^|\.)(localhost|local|internal|home|lan|test|invalid|onion)$/.test(host))fail('请使用公开网站的域名');
 return u;
}
export function frameable(headers,origin){
 if((headers.get('x-frame-options')||'').trim())return false;
 for(const policy of (headers.get('content-security-policy')||'').split(',')){
  const directive=policy.split(';').map(d=>d.trim().split(/\s+/)).find(([name])=>name?.toLowerCase()==='frame-ancestors');
  if(directive&&!directive.slice(1).some(source=>source==='*'||source==='https:'||source.replace(/\/$/,'')===origin))return false;
 }
 return true;
}
export async function probeFrame(value,origin,{fetcher=fetch,check=checkPublic}={}){
 let url=pageURL(value);
 for(let hop=0;hop<MAX_HOPS;hop++){
  if(url.port&&url.port!=='443')return {embed:false};
  try{await check(url.origin,fetcher)}catch(error){if(error?.status===400)fail('该网址解析到非公网地址，已拒绝');return {embed:false}}
  let response;
  try{response=await fetcher(url.href,{redirect:'manual',signal:AbortSignal.timeout(6000),headers:{Accept:'text/html,*/*;q=0.8','User-Agent':'KnowledgeAtlas/3.0 (frame check)'}})}catch{return {embed:false}}
  try{await response.body?.cancel()}catch{}
  if(response.status>=300&&response.status<400){
   const location=response.headers.get('location');if(!location)return {embed:false};
   try{url=pageURL(new URL(location,url).href)}catch{return {embed:false}}
   continue;
  }
  return {embed:response.ok&&frameable(response.headers,origin)};
 }
 return {embed:false};
}
