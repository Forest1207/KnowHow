// Call only after checking the authenticated owner and live attachment record.
export async function attachmentResponse(request,bucket,attachment){
 let range;
 const requested=request.headers.get('Range');
 if(requested){
  const meta=await bucket.head(attachment.object_key);if(!meta)return new Response('附件对象缺失',{status:404,headers:{'Cache-Control':'no-store'}});
  const match=/^bytes=(\d+)-(\d*)$/.exec(requested),start=Number(match?.[1]),end=match?.[2]?Number(match[2]):meta.size-1;
  if(!match||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=meta.size||end<start)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${meta.size}`,'Cache-Control':'no-store'}});
  range={offset:start,length:Math.min(end,meta.size-1)-start+1};
 }
 const object=await bucket.get(attachment.object_key,{onlyIf:request.headers,...(range?{range}:{})});
 if(!object)return new Response('附件对象缺失',{status:404,headers:{'Cache-Control':'no-store'}});
 const headers={'Cache-Control':'private, no-cache','Vary':'Cookie, X-PKM-User','Accept-Ranges':'bytes','ETag':object.httpEtag,'X-Content-Type-Options':'nosniff','Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,'Content-Security-Policy':"default-src 'none'; sandbox"};
 // R2 returns metadata only when a conditional request does not need the body.
 if(!('body' in object))return new Response(null,{status:request.headers.has('If-None-Match')?304:412,headers});
 return new Response(object.body,{status:range?206:200,headers:{...headers,'Content-Length':String(range?range.length:object.size),...(range?{'Content-Range':`bytes ${range.offset}-${range.offset+range.length-1}/${object.size}`}:{})}});
}
