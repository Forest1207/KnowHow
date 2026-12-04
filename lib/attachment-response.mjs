// Call only after checking the authenticated owner and live attachment record.
export async function attachmentResponse(request,bucket,attachment){
 const object=await bucket.get(attachment.object_key,{onlyIf:request.headers});
 if(!object)return new Response('附件对象缺失',{status:404,headers:{'Cache-Control':'no-store'}});
 const headers={'Cache-Control':'private, no-cache','Vary':'Cookie, X-PKM-User','ETag':object.httpEtag,'X-Content-Type-Options':'nosniff','Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,'Content-Security-Policy':"default-src 'none'; sandbox"};
 // R2 returns metadata only when a conditional request does not need the body.
 if(!('body' in object))return new Response(null,{status:request.headers.has('If-None-Match')?304:412,headers});
 return new Response(object.body,{headers:{...headers,'Content-Length':String(object.size)}});
}
