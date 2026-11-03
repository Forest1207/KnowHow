// Bytes never become a document URL: only decoded pixels reach the DOM.
export const MAX_BYTES=20*1024*1024, MAX_PIXELS=16*1024*1024;
export function inspect(bytes,name){
 if(!bytes.length||bytes.length>MAX_BYTES)throw Error('附件为空或超过 20 MB');
 const ext=(name||'').split('.').pop().toLowerCase(),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const ascii=(start,n)=>String.fromCharCode(...bytes.subarray(start,start+n));
 if(ext==='pdf'&&/^%PDF-[12]\.\d/.test(ascii(0,8)))return {type:'pdf'};
 let width,height,type;
 if(ext==='png'&&bytes.length>=33&&bytes.slice(0,8).every((b,i)=>b===[137,80,78,71,13,10,26,10][i])&&v.getUint32(8)===13&&ascii(12,4)==='IHDR'){
  width=v.getUint32(16);height=v.getUint32(20);type='image/png';
 }else if(['jpg','jpeg'].includes(ext)&&bytes[0]===255&&bytes[1]===216){
  let p=2;
  while(p+4<=bytes.length){
   if(bytes[p++]!==255)break;while(bytes[p]===255)p++;
   const marker=bytes[p++];if(marker===217||marker===218||p+2>bytes.length)break;
   const size=v.getUint16(p);if(size<2||p+size>bytes.length)break;
   if([192,193,194].includes(marker)&&size>=8){height=v.getUint16(p+3);width=v.getUint16(p+5);type='image/jpeg';break}p+=size;
  }
 }
 if(!type)throw Error('仅支持有效的 PDF、PNG 和 JPEG 附件');
 if(!width||!height||width>16384||height>16384||width*height>MAX_PIXELS)throw Error('图片尺寸过大，无法预览');
 return {type,width,height};
}
export async function readLimited(response,signal){
 if(Number(response.headers.get('content-length'))>MAX_BYTES)throw Error('附件超过 20 MB');
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{while(true){if(signal.aborted)throw new DOMException('Aborted','AbortError');const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_BYTES)throw Error('附件超过 20 MB');chunks.push(value)}const result=new Uint8Array(total);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length}return result}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
let active=null;
export function closePreview(){active?.close()}
export async function openPreview(attachment,{userId,onExpired,fetcher=fetch,loadPDF=()=>import('/pdfjs/pdf.mjs')}={}){
 closePreview();
 const controller=new AbortController(),dialog=document.createElement('dialog');dialog.className='attachment-preview';dialog.setAttribute('aria-labelledby','preview-title');
 let closed=false,failed=false,loading=null,pdf=null,renderTask=null,bitmap=null,pageNo=1,zoom=1,rendering=false;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 const button=(text,fn)=>{const b=node('button',text);b.type='button';b.className='outline';b.onclick=fn;return b};
 const head=node('div');head.className='preview-head';const title=node('h2',attachment.name||attachment.filename||'附件');title.id='preview-title';
 const status=node('p','正在载入…');status.setAttribute('role','status');
 const stage=node('div');stage.className='preview-stage';const canvas=node('canvas');canvas.setAttribute('aria-label','附件页面预览');stage.append(canvas);
 const toolbar=node('div');toolbar.className='preview-toolbar';const pages=node('span');pages.setAttribute('aria-live','polite');
 const close=()=>{if(closed)return;closed=true;clearTimeout(timer);controller.abort();renderTask?.cancel();bitmap?.close();bitmap=null;void loading?.destroy().catch(()=>{});pdf=null;canvas.width=canvas.height=0;dialog.close();dialog.remove();if(active?.close===close)active=null};
 const fail=message=>{failed=true;controller.abort();status.hidden=false;status.textContent=message;status.setAttribute('role','alert');clearTimeout(timer);renderTask?.cancel();bitmap?.close();bitmap=null;void loading?.destroy().catch(()=>{});loading=null;pdf=null;canvas.width=canvas.height=0;toolbar.hidden=true};
 let timer=setTimeout(()=>{controller.abort();if(!closed)fail('预览超时，请关闭后重试或下载')},30000);
 active={close};head.append(title,button('关闭',close));dialog.append(head,toolbar,status,stage);document.body.append(dialog);dialog.addEventListener('cancel',e=>{e.preventDefault();close()});dialog.addEventListener('close',close);dialog.showModal();
 const controls=[];
 async function paint(){
  if(closed||failed||rendering)return;clearTimeout(timer);timer=setTimeout(()=>{if(!closed&&!failed)fail('预览超时，请关闭后重试或下载')},30000);rendering=true;controls.forEach(b=>b.disabled=true);
  try{
   if(pdf){const page=await pdf.getPage(pageNo);if(closed||failed)return;const base=page.getViewport({scale:1});const fit=Math.min(1.5,Math.max(240,stage.clientWidth-24)/base.width);const scale=Math.min(fit*zoom,Math.sqrt(8*1024*1024/(base.width*base.height)));const viewport=page.getViewport({scale});if(!Number.isFinite(viewport.width)||viewport.width<=0||viewport.height<=0||viewport.width>16384||viewport.height>16384)throw Error('Invalid page');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,annotationMode:0});await renderTask.promise;page.cleanup();pages.textContent=`${pageNo} / ${pdf.numPages}`;
   }else if(bitmap){canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);canvas.style.width=Math.round(Math.min(bitmap.width,Math.max(240,stage.clientWidth-24))*zoom)+'px';pages.textContent=Math.round(zoom*100)+'%'}
   if(!closed&&!failed){status.textContent='';status.hidden=true;clearTimeout(timer)}
  }catch{if(!closed&&!failed)fail('无法预览此附件，请下载查看')}finally{rendering=false;if(!closed&&!failed){controls.forEach(b=>b.disabled=false);previous.disabled=!pdf||pageNo<=1;next.disabled=!pdf||pageNo>=pdf.numPages;minus.disabled=zoom<=.5;plus.disabled=zoom>=3}}
 }
 const previous=button('上一页',()=>{if(pdf&&pageNo>1){pageNo--;void paint()}}),next=button('下一页',()=>{if(pdf&&pageNo<pdf.numPages){pageNo++;void paint()}}),minus=button('缩小',()=>{zoom=Math.max(.5,zoom-.25);void paint()}),plus=button('放大',()=>{zoom=Math.min(3,zoom+.25);void paint()});controls.push(previous,next,minus,plus);toolbar.append(previous,pages,next,minus,plus);controls.forEach(b=>b.disabled=true);
 try{
  const response=await fetcher('/api/attachments/'+encodeURIComponent(attachment.id),{credentials:'same-origin',redirect:'manual',cache:'no-store',headers:{'X-PKM-User':userId},signal:controller.signal});
  if(response.status===401||response.status===403||response.status===409||response.type==='opaqueredirect'){onExpired?.();throw Error('登录或访问权限已变化，请重新登录')}
  if(!response.ok)throw Error('附件无法读取，请重新打开资料');
  const bytes=await readLimited(response,controller.signal);if(closed||failed)return;const info=inspect(bytes,attachment.name||attachment.filename);
  if(info.type==='pdf'){
   const lib=await loadPDF();if(closed||failed)return;lib.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.mjs';
   loading=lib.getDocument({data:bytes,isEvalSupported:false,enableXfa:false,useWasm:false,useWorkerFetch:false,disableFontFace:true,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,maxImageSize:MAX_PIXELS,canvasMaxAreaInBytes:32*1024*1024,disableAutoFetch:true,disableStream:true,disableRange:true,stopAtErrors:true,cMapUrl:'/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/pdfjs/standard_fonts/'});
   loading.onPassword=()=>{if(!closed)fail('加密 PDF 请下载后查看')};pdf=await loading.promise;if(closed||failed)return;if(pdf.numPages>500)throw Error('PDF 超过 500 页，请下载查看');
  }else{
   const decoded=await createImageBitmap(new Blob([bytes],{type:info.type}));if(closed||failed){decoded.close();return}bitmap=decoded;if(bitmap.width*bitmap.height>MAX_PIXELS)throw Error('图片尺寸过大，无法预览');previous.hidden=next.hidden=true;
  }
  await paint();
 }catch(error){if(!closed&&!failed)fail(error.name==='AbortError'?'预览超时，请重试':error.message||'无法预览此附件，请下载查看')}
}
if(typeof window!=='undefined'){window.addEventListener('pagehide',closePreview);window.addEventListener('popstate',closePreview)}
