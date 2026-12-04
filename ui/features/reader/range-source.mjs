export const PDF_CHUNK=65536;
// All byte requests keep the same authenticated owner and object version.
export async function openRangeSource({url,userId,fetcher,signal,onExpired,read,onProgress,maxBytes}){
 const request=async(range,etag)=>{
  const response=await fetcher(url,{credentials:'same-origin',redirect:'manual',cache:'no-cache',headers:{'X-PKM-User':userId,Range:range,...(etag?{'If-Match':etag}:{})},signal});
  if(response.status===401||response.type==='opaqueredirect'){onExpired?.();throw Error('登录已变化，请重新登录')}
  if(response.status===403||response.status===409){const detail=await response.json().catch(()=>null);if(detail?.code==='account_changed'||detail?.code==='authentication_required')onExpired?.();throw Error(detail?.error||'没有权限打开这个文件')}
  if(response.status===412)throw Error('文件已更新，请重新打开');
  if(!response.ok)throw Error('附件无法读取，请重新打开资料');
  return response;
 };
 const first=await request(`bytes=0-${PDF_CHUNK-1}`);
 if(first.status!==206)return {bytes:await read(first,signal,onProgress)};
 const match=/^bytes 0-(\d+)\/(\d+)$/.exec(first.headers.get('content-range')||'');
 const length=Number(match?.[2]),etag=first.headers.get('etag');
 if(!match||!etag||!Number.isSafeInteger(length)||length<1||length>maxBytes){await first.body?.cancel();throw Error('PDF 分段响应无效或文件超过 20 MB')}
 const bytes=await read(first,signal);if(bytes.length!==Number(match[1])+1||bytes.length>length)throw Error('PDF 分段长度不匹配');
 let received=bytes.length;onProgress?.(received,length);
 return {bytes,length,transport(lib,onError){
  const transport=new lib.PDFDataRangeTransport(length,bytes,false);
  transport.requestDataRange=(begin,end)=>{void (async()=>{
   const response=await request(`bytes=${begin}-${end-1}`,etag);
   if(response.status!==206||response.headers.get('content-range')!==`bytes ${begin}-${end-1}/${length}`||response.headers.get('etag')!==etag){await response.body?.cancel();throw Error('PDF 文件版本或分段响应已变化，请重新打开')}
   const chunk=await read(response,signal);if(chunk.length!==end-begin)throw Error('PDF 分段下载不完整');
   if(signal.aborted)return;received+=chunk.length;onProgress?.(Math.min(received,length),length);transport.onDataRange(begin,chunk);
  })().catch(error=>{if(!signal.aborted)onError(error)})};
  return transport;
 }};
}
