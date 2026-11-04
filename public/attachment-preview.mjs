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

const sessions=new Map(), thumbnails=new Set();
let shell=null, tabbar=null, libraryTab=null, windowTitle=null, readerWindow=null, current=null, owner=null, maximized=false;
const node=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n};
const button=(text,label,fn)=>{const b=node('button',text);b.type='button';b.title=label;b.setAttribute('aria-label',label);b.onclick=fn;return b};
function readerMode(open){document.body.classList?.toggle('attachment-reader-open',open);if(shell){shell.className='attachment-reader'+(open?' is-reading':'')+(maximized?' reader-maximized':'');shell.hidden=!open}}
export function showLibrary(){current=null;readerMode(false);if(windowTitle)windowTitle.textContent='我的文库';for(const s of sessions.values()){s.panel.hidden=true;s.tab.setAttribute('aria-selected','false')}libraryTab?.setAttribute('aria-selected','true')}
 export function closePreview(){for(const dispose of [...thumbnails])dispose();for(const s of [...sessions.values()])s.close();shell?.remove();shell=tabbar=libraryTab=windowTitle=readerWindow=null;owner=null;maximized=false;readerMode(false)}
function ensureShell(userId){
 if(owner!==null&&owner!==userId)closePreview();owner=userId;
 if(shell)return;
 shell=node('section',undefined,'attachment-reader');shell.setAttribute('aria-label','文件阅读器');
 const window=node('div',undefined,'reader-window');readerWindow=window;
 const titlebar=node('div',undefined,'reader-titlebar');
 const lights=node('div',undefined,'reader-lights');
 const closeLight=button('','关闭阅读器',closePreview);closeLight.className='reader-light reader-light-close';
 const minLight=button('','收起到我的文库',showLibrary);minLight.className='reader-light reader-light-min';
 const maxLight=button('','全屏阅读',()=>{maximized=!maximized;shell.classList?.toggle('reader-maximized',maximized);maxLight.setAttribute('aria-pressed',String(maximized))});maxLight.className='reader-light reader-light-max';maxLight.setAttribute('aria-pressed','false');
 lights.append(closeLight,minLight,maxLight);
 windowTitle=node('span','文件阅读器','reader-window-title');windowTitle.id='readerWindowTitle';
 titlebar.append(lights,windowTitle,node('span',undefined,'reader-titlebar-spacer'));
 tabbar=node('div',undefined,'reader-tabs');tabbar.setAttribute('role','tablist');
 libraryTab=button('▥ 我的文库','返回我的文库',showLibrary);libraryTab.className='reader-library-tab';libraryTab.setAttribute('role','tab');
 tabbar.append(libraryTab);window.append(titlebar,tabbar);shell.append(window);
 const main=document.querySelector?.('main')||document.body;if(main.prepend)main.prepend(shell);else main.append(shell);
}
function activate(s){current=s;readerMode(true);if(windowTitle)windowTitle.textContent=s?.name||'文件阅读器';libraryTab.setAttribute('aria-selected','false');for(const entry of sessions.values()){entry.panel.hidden=entry!==s;entry.tab.setAttribute('aria-selected',String(entry===s))}s.paint?.()}
function makeResource(attachment,{userId,onExpired,fetcher=fetch,loadPDF=()=>import('/pdfjs/pdf.mjs')}={}){
 const controller=new AbortController();let loading=null,bitmap=null,closed=false;
 const resource={controller,pdf:null,bitmap:null,info:null,close(){if(closed)return;closed=true;controller.abort();bitmap?.close();bitmap=null;void loading?.destroy().catch(()=>{});resource.pdf=resource.bitmap=null;}};
 resource.ready=(async()=>{
  const response=await fetcher('/api/attachments/'+encodeURIComponent(attachment.id),{credentials:'same-origin',redirect:'manual',cache:'no-store',headers:{'X-PKM-User':userId},signal:controller.signal});
  if([401,403,409].includes(response.status)||response.type==='opaqueredirect'){onExpired?.();throw Error('登录或访问权限已变化，请重新登录')}
  if(!response.ok)throw Error('附件无法读取，请重新打开资料');
  const bytes=await readLimited(response,controller.signal);if(closed)throw new DOMException('Aborted','AbortError');
  const info=inspect(bytes,attachment.name||attachment.filename);resource.info=info;
  if(info.type==='pdf'){
   const lib=await loadPDF();if(closed)throw new DOMException('Aborted','AbortError');lib.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.mjs';
   loading=lib.getDocument({data:bytes,isEvalSupported:false,enableXfa:false,useWasm:false,useWorkerFetch:false,disableFontFace:true,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,maxImageSize:MAX_PIXELS,canvasMaxAreaInBytes:32*1024*1024,disableAutoFetch:true,disableStream:true,disableRange:true,stopAtErrors:true,cMapUrl:'/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/pdfjs/standard_fonts/'});
   loading.onPassword=()=>{resource.passwordProtected=true;resource.close()};
   const pdf=await loading.promise;if(closed)throw Error(resource.passwordProtected?'加密 PDF 请下载后查看':'预览已关闭');if(pdf.numPages>500)throw Error('PDF 超过 500 页，请下载查看');resource.pdf=pdf;
  }else{
   const decoded=await createImageBitmap(new Blob([bytes],{type:info.type}));if(closed){decoded.close();throw new DOMException('Aborted','AbortError')}bitmap=decoded;
   if(bitmap.width*bitmap.height>MAX_PIXELS)throw Error('图片尺寸过大，无法预览');resource.bitmap=bitmap;
  }
  return resource;
 })();return resource;
}
export function mountAttachmentInfo(host,attachment,options={}){
 const frame=node('button',undefined,'attachment-thumbnail');frame.type='button';frame.title='打开文件阅读器';frame.setAttribute('aria-label','打开 '+(attachment.name||attachment.filename||'附件'));
 const canvas=node('canvas');canvas.setAttribute('aria-label','附件首页缩略图');const status=node('span','正在载入首页…','attachment-thumbnail-status');status.setAttribute('role','status');frame.append(canvas,status);host.append(frame);
 const resource=makeResource(attachment,options);let disposed=false,renderTask=null;
 const dispose=()=>{if(disposed)return;disposed=true;clearTimeout(timer);renderTask?.cancel();resource.close();canvas.width=canvas.height=0;frame.remove();thumbnails.delete(dispose)};
 const fail=message=>{if(disposed)return;clearTimeout(timer);renderTask?.cancel();resource.close();canvas.width=canvas.height=0;status.textContent=message;status.setAttribute('role','alert');options.onError?.(message)};
 const timer=setTimeout(()=>fail('首页预览超时，点击打开重试'),30000);thumbnails.add(dispose);
 frame.onclick=()=>{if(!disposed)(options.onOpen||(()=>openPreview(attachment,options)))()};
 void resource.ready.then(async r=>{
  if(disposed||r.controller.signal.aborted)return;
  if(r.pdf){const page=await r.pdf.getPage(1);if(disposed||r.controller.signal.aborted)return;const base=page.getViewport({scale:1}),scale=Math.min(2,Math.max(240,host.clientWidth||320)/base.width,Math.sqrt(2*1024*1024/(base.width*base.height)));const viewport=page.getViewport({scale});if(!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height)||viewport.width<=0||viewport.height<=0||viewport.width>16384||viewport.height>16384)throw Error('无效页面尺寸');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,annotationMode:0});await renderTask.promise;page.cleanup();if(!disposed)options.onMetadata?.({numPages:r.pdf.numPages,type:'pdf'});
  }else{canvas.width=r.bitmap.width;canvas.height=r.bitmap.height;canvas.getContext('2d').drawImage(r.bitmap,0,0);if(!disposed)options.onMetadata?.({...r.info,numPages:1})}
  if(!disposed&&!r.controller.signal.aborted){status.hidden=true;clearTimeout(timer);resource.close()}
 }).catch(error=>{if(!disposed)fail(error.message||'首页无法预览，点击打开重试')});return dispose;
}
export async function openPreview(attachment,options={}){
 ensureShell(options.userId);const id=String(attachment.id);
 if(sessions.has(id)){activate(sessions.get(id));return}
 // Keep decoded documents bounded; an evicted tab can be opened again from the library.
 if(sessions.size>=5)sessions.values().next().value.close();
 ensureShell(options.userId);
 const panel=node('div',undefined,'reader-panel'),tabWrap=node('div',undefined,'reader-document-tab'),tab=button('▱ '+(attachment.name||attachment.filename||'附件'),'切换文件',()=>activate(session));tab.setAttribute('role','tab');
 const status=node('p','正在载入…','reader-status');status.setAttribute('role','status');
 const toolbar=node('div',undefined,'reader-toolbar');toolbar.setAttribute('aria-label','文件阅读工具');
 const stage=node('div',undefined,'reader-stage');stage.tabIndex=0;const canvas=node('canvas');canvas.setAttribute('aria-label','附件页面预览');stage.append(canvas);panel.append(toolbar,status,stage);(readerWindow||shell).append(panel);tabbar.append(tabWrap);
 let closed=false,failed=false,pageNo=1,zoom=1,fitMode='width',renderTask=null,rendering=false,pending=false,timer,resizeObserver;
 const resource=makeResource(attachment,options);
 const close=()=>{if(closed)return;closed=true;clearTimeout(timer);resizeObserver?.disconnect();renderTask?.cancel();resource.close();canvas.width=canvas.height=0;panel.remove();tabWrap.remove();sessions.delete(id);if(current===session)showLibrary();if(!sessions.size){shell?.remove();shell=tabbar=libraryTab=null;readerMode(false)}};
 const session={name:attachment.name||attachment.filename||'附件',panel,tab,close,paint:()=>{if(resource.pdf||resource.bitmap)void paint()}};sessions.set(id,session);
 tabWrap.append(tab,button('×','关闭 '+(attachment.name||attachment.filename||'附件'),close));activate(session);
 const fail=message=>{if(closed||failed)return;failed=true;clearTimeout(timer);renderTask?.cancel();resource.close();canvas.width=canvas.height=0;status.hidden=false;status.textContent=message;status.setAttribute('role','alert');controls.forEach(b=>b.disabled=true)};
 const armTimeout=()=>{clearTimeout(timer);timer=setTimeout(()=>fail('预览超时，请关闭后重试或下载'),30000)};armTimeout();
 const previous=button('⌃','上一页',()=>go(pageNo-1)),next=button('⌄','下一页',()=>go(pageNo+1));
 const pageInput=node('input');pageInput.type='number';pageInput.min='1';pageInput.value='1';pageInput.setAttribute('aria-label','页码');pageInput.onchange=()=>go(Number(pageInput.value));
 const pages=node('span','/ —','reader-page-count');pages.setAttribute('aria-live','polite');
 const zoomLabel=node('span','100%','reader-zoom-label');
 const minus=button('−','缩小',()=>{zoom=Math.max(.5,zoom-.25);void paint()}),plus=button('＋','放大',()=>{zoom=Math.min(3,zoom+.25);void paint()});
 const fitWidth=button('↔','适合宽度',()=>{fitMode='width';zoom=1;void paint()}),fitPage=button('▣','适合整页',()=>{fitMode='page';zoom=1;void paint()});
 const download=node('a','↓ 下载原文件','reader-download');download.href='/api/attachments/'+encodeURIComponent(attachment.id);download.download=attachment.name||attachment.filename||'';
 const controls=[previous,next,pageInput,minus,plus,fitWidth,fitPage];controls.forEach(b=>b.disabled=true);toolbar.append(minus,plus,fitWidth,fitPage,zoomLabel,node('span','','reader-separator'),previous,next,pageInput,pages,download);
 function go(value){if(!resource.pdf||!Number.isInteger(value)||value<1||value>resource.pdf.numPages){pageInput.value=String(pageNo);return}pageNo=value;stage.scrollTop=0;void paint()}
 async function paint(){
  if(closed||failed)return;if(rendering){pending=true;return}rendering=true;armTimeout();controls.forEach(b=>b.disabled=true);
  try{
   const pdf=resource.pdf,bitmap=resource.bitmap;
   if(pdf){const paintedPage=pageNo,page=await pdf.getPage(paintedPage);if(closed||failed)return;const base=page.getViewport({scale:1});const widthFit=Math.min(1.5,Math.max(240,stage.clientWidth-48)/base.width),heightFit=Math.max(180,(stage.clientHeight||800)-48)/base.height;const fit=fitMode==='page'?Math.min(widthFit,heightFit):widthFit;const scale=Math.min(fit*zoom,Math.sqrt(8*1024*1024/(base.width*base.height)));const viewport=page.getViewport({scale});if(!Number.isFinite(viewport.width)||viewport.width<=0||viewport.height<=0||viewport.width>16384||viewport.height>16384)throw Error('无效页面尺寸');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,annotationMode:0});await renderTask.promise;page.cleanup();pages.textContent='/ '+pdf.numPages;pageInput.max=String(pdf.numPages);pageInput.value=String(pageNo);zoomLabel.textContent=Math.round(scale*100)+'%';
   }else if(bitmap){canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);const widthFit=Math.min(1,Math.max(240,stage.clientWidth-48)/bitmap.width),heightFit=Math.max(180,(stage.clientHeight||800)-48)/bitmap.height;const fit=fitMode==='page'?Math.min(widthFit,heightFit):widthFit;canvas.style.width=Math.round(bitmap.width*fit*zoom)+'px';pages.textContent='/ 1';zoomLabel.textContent=Math.round(fit*zoom*100)+'%'}
   if(!closed&&!failed){status.hidden=true;clearTimeout(timer)}
  }catch{if(!closed&&!failed)fail('无法预览此附件，请下载查看')}finally{rendering=false;if(!closed&&!failed){controls.forEach(b=>b.disabled=false);previous.disabled=!resource.pdf||pageNo<=1;next.disabled=!resource.pdf||pageNo>=resource.pdf.numPages;pageInput.disabled=!resource.pdf;minus.disabled=zoom<=.5;plus.disabled=zoom>=3;fitWidth.setAttribute('aria-pressed',String(fitMode==='width'));fitPage.setAttribute('aria-pressed',String(fitMode==='page'));if(pending){pending=false;void paint()}}}
 }
 stage.onkeydown=e=>{if(e.key==='PageDown'){e.preventDefault();go(pageNo+1)}else if(e.key==='PageUp'){e.preventDefault();go(pageNo-1)}};
 if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(current===session&&(resource.pdf||resource.bitmap))void paint()});resizeObserver.observe(stage)}
 try{await resource.ready;if(closed||failed)return;await paint()}catch(error){if(!closed&&!failed)fail(resource.passwordProtected?'加密 PDF 请下载后查看':error.name==='AbortError'?'预览已取消，请重试':error.message||'无法预览此附件，请下载查看')}
}
if(typeof window!=='undefined'){window.addEventListener('pagehide',closePreview);window.addEventListener('popstate',closePreview)}
