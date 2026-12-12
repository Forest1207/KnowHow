import {readerIcon} from './features/reader/icons.mjs';
import {openRangeSource,PDF_CHUNK} from './features/reader/range-source.mjs';
import {installReaderShortcuts} from './features/reader/shortcuts.mjs';
import {node,button} from './features/reader/dom.mjs';
import {readerTools} from './features/reader/tools.mjs';
export const MAX_BYTES=20*1024*1024, MAX_PIXELS=16*1024*1024;
export function inspect(bytes,name,mime=""){
 if(!bytes.length||bytes.length>MAX_BYTES)throw Error('附件为空或超过 20 MB');
 const ext=(name||'').split('.').pop().toLowerCase(),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const ascii=(start,n)=>String.fromCharCode(...bytes.subarray(start,start+n));
 if((ext==='pdf'||mime==='application/pdf')&&/^%PDF-[12]\.\d/.test(ascii(0,8)))return {type:'pdf'};
 if(['md','markdown','txt'].includes(ext)||['text/markdown','text/plain'].includes(mime)){
  try{return {type:'text',text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}}catch{throw Error('文本附件无法按 UTF-8 解码')}
 }
 let width,height,type;
 if((ext==='png'||mime==='image/png')&&bytes.length>=33&&bytes.slice(0,8).every((b,i)=>b===[137,80,78,71,13,10,26,10][i])&&v.getUint32(8)===13&&ascii(12,4)==='IHDR'){
  width=v.getUint32(16);height=v.getUint32(20);type='image/png';
 }else if((['jpg','jpeg'].includes(ext)||mime==='image/jpeg')&&bytes[0]===255&&bytes[1]===216){
  let p=2;
  while(p+4<=bytes.length){
   if(bytes[p++]!==255)break;while(bytes[p]===255)p++;
   const marker=bytes[p++];if(marker===217||marker===218||p+2>bytes.length)break;
   const size=v.getUint16(p);if(size<2||p+size>bytes.length)break;
   if([192,193,194].includes(marker)&&size>=8){height=v.getUint16(p+3);width=v.getUint16(p+5);type='image/jpeg';break}p+=size;
  }
 }
 if(!type)throw Error('此文件格式无法预览，请下载原文件');
 if(!width||!height||width>16384||height>16384||width*height>MAX_PIXELS)throw Error('图片尺寸过大，无法预览');
 return {type,width,height};
}
export async function readLimited(response,signal,onProgress){
 if(Number(response.headers.get('content-length'))>MAX_BYTES)throw Error('附件超过 20 MB');
 const reader=response.body.getReader(),chunks=[];let total=0,reported=-1;
 const expected=Number(response.headers.get('content-length'))||0;
 const progress=done=>{const step=expected?Math.min(100,Math.floor(total*100/expected)):Math.floor(total/65536);if(done||step!==reported){reported=step;onProgress?.(total,expected)}};
 try{while(true){if(signal.aborted)throw new DOMException('Aborted','AbortError');const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_BYTES)throw Error('附件超过 20 MB');chunks.push(value);progress(false)}progress(true);const result=new Uint8Array(total);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length}return result}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}

const sessions=new Map(), thumbnails=new Set(), dormantTabs=new Map();
let shell=null, tabbar=null, libraryTab=null, windowTitle=null, readerWindow=null, current=null, owner=null, maximized=false;
function activeDocument(id){
 if(!owner)return;
 try{const key='knowhow-reader:'+owner;if(id)sessionStorage.setItem(key,id);else sessionStorage.removeItem(key)}catch{}
}
function closeTabButton(label,close){
 const control=button('',label,close);
 control.append(readerIcon('close'));
 return control;
}
function rememberTabs(){
 if(!owner)return;
 try{sessionStorage.setItem('knowhow-reader-tabs:'+owner,JSON.stringify([...dormantTabs.keys(),...sessions.keys()].slice(-5)))}catch{}
}
function restoreTabs(options,activeId){
 if(!options.findAttachment||sessions.size||dormantTabs.size)return;
 try{
  let ids=JSON.parse(sessionStorage.getItem('knowhow-reader-tabs:'+owner)||'[]');
  if(!Array.isArray(ids))ids=[];
  if(!ids.length){const last=localStorage.getItem('knowhow-last-reader:'+owner);if(last)ids=[last]}
  for(const id of ids.slice(-5)){
   if(id===activeId||dormantTabs.has(id))continue;
   const file=options.findAttachment(id);if(!file)continue;
   const wrap=node('div',undefined,'reader-document-tab');
   const tab=button(file.name||file.filename,'继续阅读',()=>options.openAttachment(file));tab.setAttribute('role','tab');tab.prepend(readerIcon('file'));tab.setAttribute('aria-selected','false');
   wrap.append(tab,closeTabButton('关闭文件',()=>{wrap.remove();dormantTabs.delete(id);rememberTabs()}));
   tabbar.append(wrap);dormantTabs.set(id,wrap);
  }
 }catch{}
}
function readPosition(owner,id){
 try{return JSON.parse(localStorage.getItem('knowhow-page:'+owner+':'+id))||{}}catch{return {}}
}
function readerMode(open){document.body.classList?.toggle('attachment-reader-open',open);if(shell){shell.className='attachment-reader'+(open?' is-reading':'')+(maximized?' reader-maximized':'');shell.hidden=!open;if(open&&!shell.open)shell.showModal();else if(!open&&shell.open)shell.close()}}
export function isPreviewOpen(){return Boolean(current&&shell&&!shell.hidden)}
export function showLibrary(){activeDocument(null);current?.suspend?.();current=null;readerMode(false);if(windowTitle)windowTitle.textContent='我的文库';for(const s of sessions.values()){s.panel.hidden=true;s.tab.setAttribute('aria-selected','false')}libraryTab?.setAttribute('aria-selected','true')}
 export function closePreview(){readerMode(false);dormantTabs.clear();for(const dispose of [...thumbnails])dispose();for(const s of [...sessions.values()])s.close();shell?.remove();shell=tabbar=libraryTab=windowTitle=readerWindow=null;owner=null;maximized=false;readerMode(false)}
function exitReader(){if(current?.closePanels?.())return;if(maximized){setMaximized(false);return}showLibrary()}
function setMaximized(value){maximized=value;shell?.classList.toggle('reader-maximized',value);shell?.querySelector('.reader-light-max')?.setAttribute('aria-pressed',String(value))}
function progressLabel(read,total){return total?Math.min(100,Math.floor(read*100/total))+'%':(read/1048576).toFixed(1)+' MB'}
function ensureShell(userId){
 if(owner!==null&&owner!==userId)closePreview();owner=userId;
 if(shell)return;
 shell=node('dialog',undefined,'attachment-reader');shell.setAttribute('aria-label','文件阅读器');shell.addEventListener('cancel',event=>{event.preventDefault();exitReader()});
 installReaderShortcuts(shell,{session:()=>current,escape:exitReader});
 const window=node('div',undefined,'reader-window');readerWindow=window;
 const titlebar=node('div',undefined,'reader-titlebar');
 const lights=node('div',undefined,'reader-lights');
 const closeLight=button('','关闭阅读器',closePreview);closeLight.className='reader-light reader-light-close';
 const minLight=button('','收起到我的文库',showLibrary);minLight.className='reader-light reader-light-min';
 const maxLight=button('','全屏阅读',()=>{setMaximized(!maximized)});maxLight.className='reader-light reader-light-max';maxLight.setAttribute('aria-pressed','false');
 lights.append(closeLight,minLight,maxLight);
 windowTitle=node('span','文件阅读器','reader-window-title');windowTitle.id='readerWindowTitle';
 titlebar.append(lights,windowTitle,node('span',undefined,'reader-titlebar-spacer'));
 tabbar=node('div',undefined,'reader-tabs');tabbar.setAttribute('role','tablist');
 libraryTab=button('我的文库','返回我的文库',showLibrary);libraryTab.prepend(readerIcon('library'));libraryTab.className='reader-library-tab';libraryTab.setAttribute('role','tab');
 tabbar.append(libraryTab);window.append(titlebar,tabbar);shell.append(window);
 const main=document.querySelector?.('main')||document.body;if(main.prepend)main.prepend(shell);else main.append(shell);
}
function activate(s){if(current!==s)current?.suspend?.();current=s;activeDocument(s.id);readerMode(true);if(windowTitle)windowTitle.textContent=s?.name||'文件阅读器';libraryTab.setAttribute('aria-selected','false');for(const entry of sessions.values()){entry.panel.hidden=entry!==s;entry.tab.setAttribute('aria-selected',String(entry===s))}s.paint?.()}
function makeResource(attachment,{userId,onExpired,onProgress,fetcher=fetch,loadPDF=()=>import('/pdfjs/pdf.mjs')}={}){
 const controller=new AbortController();let loading=null,bitmap=null,closed=false;
 const resource={controller,pdf:null,lib:null,bitmap:null,info:null,close(){if(closed)return;closed=true;controller.abort();bitmap?.close();bitmap=null;void loading?.destroy().catch(()=>{});resource.pdf=resource.bitmap=null;}};
 resource.ready=(async()=>{
  let bytes,source;
  if(/pdf/i.test(attachment.mime||'')||/\.pdf$/i.test(attachment.name||attachment.filename||'')){
   source=await openRangeSource({url:'/api/attachments/'+encodeURIComponent(attachment.id),userId,fetcher,signal:controller.signal,onExpired,read:readLimited,onProgress,maxBytes:MAX_BYTES});bytes=source.bytes;
  }else{
  const response=await fetcher('/api/attachments/'+encodeURIComponent(attachment.id),{credentials:'same-origin',redirect:'manual',cache:'no-cache',headers:{'X-PKM-User':userId},signal:controller.signal});
  if(response.status===401||response.type==='opaqueredirect'){onExpired?.();throw Error('登录已变化，请重新登录')}
  if(response.status===403||response.status===409){const detail=await response.json().catch(()=>null);if(detail?.code==='account_changed'||detail?.code==='authentication_required')onExpired?.();throw Error(detail?.error||'没有权限打开这个文件')}
  if(response.status===404)throw Error('这个附件已移除，或云端没有找到原文件');
  if(!response.ok)throw Error('附件无法读取，请重新打开资料');
  bytes=await readLimited(response,controller.signal,onProgress);if(closed)throw new DOMException('Aborted','AbortError');
  }
  const info=inspect(bytes,attachment.name||attachment.filename,(attachment.mime||'').toLowerCase());resource.info=info;
  if(info.type==='pdf'){
   const lib=await loadPDF();if(closed)throw new DOMException('Aborted','AbortError');lib.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.mjs';
   loading=lib.getDocument({...(source?.transport?{range:source.transport(lib,()=>resource.close()),length:source.length,rangeChunkSize:PDF_CHUNK}:{data:bytes}),isEvalSupported:false,enableXfa:false,useWasm:false,useWorkerFetch:false,disableFontFace:true,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,maxImageSize:MAX_PIXELS,canvasMaxAreaInBytes:32*1024*1024,disableAutoFetch:true,disableStream:true,disableRange:!source?.transport,stopAtErrors:true,cMapUrl:'/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/pdfjs/standard_fonts/',wasmUrl:'/pdfjs/decoders/'});
   loading.onPassword=()=>{resource.passwordProtected=true;resource.close()};
   const pdf=await loading.promise;if(closed)throw Error(resource.passwordProtected?'加密 PDF 请下载后查看':'预览已关闭');if(pdf.numPages>500)throw Error('PDF 超过 500 页，请下载查看');resource.pdf=pdf;resource.lib=lib;
  }else if(info.type!=='text'){
   const decoded=await createImageBitmap(new Blob([bytes],{type:info.type}));if(closed){decoded.close();throw new DOMException('Aborted','AbortError')}bitmap=decoded;
   if(bitmap.width*bitmap.height>MAX_PIXELS)throw Error('图片尺寸过大，无法预览');resource.bitmap=bitmap;
  }
  return resource;
 })();return resource;
}
export function mountAttachmentInfo(host,attachment,options={}){
 const frame=node('button',undefined,'attachment-thumbnail');frame.type='button';frame.title='打开文件阅读器';frame.setAttribute('aria-label','打开 '+(attachment.name||attachment.filename||'附件'));
 const canvas=node('canvas');canvas.setAttribute('aria-label','附件首页缩略图');const status=node('span','正在载入首页…','attachment-thumbnail-status');status.setAttribute('role','status');frame.append(canvas,status);host.append(frame);
 let disposed=false,renderTask=null;const resource=makeResource(attachment,{...options,onProgress:(read,total)=>{if(!disposed)status.textContent='正在载入首页… '+progressLabel(read,total)}});
 const dispose=()=>{if(disposed)return;disposed=true;clearTimeout(timer);renderTask?.cancel();resource.close();canvas.width=canvas.height=0;frame.remove();thumbnails.delete(dispose)};
 const fail=message=>{if(disposed)return;clearTimeout(timer);renderTask?.cancel();resource.close();canvas.width=canvas.height=0;status.textContent=message;status.setAttribute('role','alert');options.onError?.(message)};
 const timer=setTimeout(()=>fail('首页预览超时，点击打开重试'),30000);thumbnails.add(dispose);
 frame.onclick=()=>{if(!disposed)(options.onOpen||(()=>openPreview(attachment,options)))()};
 void resource.ready.then(async r=>{
  if(disposed||r.controller.signal.aborted)return;
  if(r.pdf){const page=await r.pdf.getPage(1);if(disposed||r.controller.signal.aborted)return;const dpr=Math.min(2,Math.max(1,window.devicePixelRatio||1));const base=page.getViewport({scale:1}),scale=Math.min(2,Math.max(240,host.clientWidth||320)/base.width,Math.sqrt(2*1024*1024/(dpr*dpr*base.width*base.height)));const viewport=page.getViewport({scale});if(!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height)||viewport.width<=0||viewport.height<=0||viewport.width*dpr>16384||viewport.height*dpr>16384)throw Error('无效页面尺寸');canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);canvas.style.width=Math.round(viewport.width)+'px';canvas.style.height=Math.round(viewport.height)+'px';renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:dpr===1?null:[dpr,0,0,dpr,0,0],annotationMode:0});await renderTask.promise;page.cleanup();if(!disposed)options.onMetadata?.({numPages:r.pdf.numPages,type:'pdf'});
  }else if(r.info.type==='text'){canvas.hidden=true;frame.append(node('span',r.info.text.slice(0,140),'attachment-thumbnail-status'));options.onMetadata?.({type:'text',numPages:1})}else{canvas.width=r.bitmap.width;canvas.height=r.bitmap.height;canvas.getContext('2d').drawImage(r.bitmap,0,0);if(!disposed)options.onMetadata?.({...r.info,numPages:1})}
  if(!disposed&&!r.controller.signal.aborted){status.hidden=true;clearTimeout(timer);resource.close()}
 }).catch(error=>{if(!disposed)fail(error.message||'首页无法预览，点击打开重试')});return dispose;
}
export async function openPreview(attachment,options={}){
 ensureShell(options.userId);const id=String(attachment.id);
 restoreTabs(options,id);
 if(dormantTabs.has(id)){dormantTabs.get(id).remove();dormantTabs.delete(id)}
 if(dormantTabs.size&&sessions.size+dormantTabs.size>=5&&!sessions.has(id)){const oldest=dormantTabs.keys().next().value;dormantTabs.get(oldest).remove();dormantTabs.delete(oldest)}
 if(sessions.has(id)){const prior=sessions.get(id);if(!prior.failed?.()){activate(prior);if(options.anchor)prior.jump(options.anchor);return}prior.close()}
 if(sessions.size>=5)sessions.values().next().value.close();
 ensureShell(options.userId);
 const panel=node('div',undefined,'reader-panel'),tabWrap=node('div',undefined,'reader-document-tab'),tab=button((attachment.name||attachment.filename||'附件'),'切换文件',()=>activate(session));tab.setAttribute('role','tab');tab.prepend(readerIcon('file'));
 const status=node('p','正在载入…','reader-status');status.setAttribute('role','status');
 const toolbar=node('div',undefined,'reader-toolbar');toolbar.setAttribute('aria-label','文件阅读工具');
 const work=node('div',undefined,'reader-work');const stage=node('div',undefined,'reader-stage');stage.tabIndex=0;
 const surface=node('div',undefined,'reader-sheet'),canvas=node('canvas');canvas.setAttribute('aria-label','附件页面预览');
 const textLayer=node('div',undefined,'reader-text-layer'),marks=node('div',undefined,'reader-marks');marks.setAttribute('aria-hidden','true');
 surface.append(canvas,textLayer,marks);stage.append(surface);work.append(stage);panel.append(toolbar,status,work);(readerWindow||shell).append(panel);tabbar.append(tabWrap);
 let closed=false,failed=false,pageNo=1,zoom=1,fitMode='width',renderTask=null,rendering=false,pending=false,timer,resizeObserver;
 const position=readPosition(options.userId,id);
 pageNo=Number.isSafeInteger(position.page)&&position.page>0?position.page:1;
 zoom=Number.isFinite(position.zoom)?Math.min(3,Math.max(.5,position.zoom)):1;
 fitMode=position.fitMode==='page'?'page':'width';
 let requestedAnchor=options.anchor,restoreScroll=!requestedAnchor;
 stage.addEventListener('scroll',()=>{if(!restoreScroll)rememberPosition()},{passive:true});
 function rememberPosition(){
  if(!closed&&!failed&&current===session)try{localStorage.setItem('knowhow-last-reader:'+options.userId,id);localStorage.setItem('knowhow-page:'+options.userId+':'+id,JSON.stringify({page:pageNo,zoom,fitMode,top:stage.scrollTop,left:stage.scrollLeft}))}catch{}
 }
 const resource=makeResource(attachment,{...options,onProgress:(read,total)=>{if(!closed&&!failed)status.textContent='正在载入… '+progressLabel(read,total)}});
 const close=()=>{if(closed)return;closed=true;reader.dispose();clearTimeout(timer);resizeObserver?.disconnect();renderTask?.cancel();resource.close();canvas.width=canvas.height=0;panel.remove();tabWrap.remove();sessions.delete(id);rememberTabs();if(current===session)showLibrary();if(!sessions.size&&!dormantTabs.size){shell?.remove();shell=tabbar=libraryTab=null;readerMode(false)}};
 const reader=readerTools({work,stage,textLayer,marks,resource,attachment,options,go,currentPage:()=>pageNo});
 const session={id,goPage:go,pageInfo:()=>({page:pageNo,pages:resource.pdf?.numPages||1}),zoomBy:delta=>{if(closed||failed||!resource.info)return;zoom=Math.max(.5,Math.min(3,zoom+delta));void paint()},focusSearch:reader.focusSearch,closePanels:reader.closePanels,jump(value){requestedAnchor=value;if(resource.pdf){reader.locate(value);requestedAnchor=null}},name:attachment.name||attachment.filename||'附件',panel,tab,close,failed:()=>failed,suspend:reader.suspend,paint:()=>{if(resource.pdf||resource.bitmap||resource.info?.type==='text')void paint()}};sessions.set(id,session);rememberTabs();
 tabWrap.append(tab,closeTabButton('关闭 '+(attachment.name||attachment.filename||'附件'),close));activate(session);
 const fail=message=>{if(closed||failed)return;failed=true;clearTimeout(timer);renderTask?.cancel();resource.close();canvas.width=canvas.height=0;status.hidden=false;status.textContent=message;status.setAttribute('role','alert');controls.forEach(b=>b.disabled=true);reader.dispose()};
 const armTimeout=()=>{clearTimeout(timer);timer=setTimeout(()=>fail('预览超时，请关闭后重试或下载'),30000)};armTimeout();
 const tool=(name,label,action)=>{
  const control=button('',label,action);
  control.className='reader-icon-control';
  control.append(readerIcon(name));
  return control;
 };
 const previous=tool('up','上一页',()=>go(pageNo-1)),next=tool('down','下一页',()=>go(pageNo+1));
 const pageInput=node('input');pageInput.type='number';pageInput.min='1';pageInput.value='1';pageInput.setAttribute('aria-label','页码');pageInput.onchange=()=>go(Number(pageInput.value));pageInput.onfocus=()=>pageInput.select();pageInput.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();go(Number(pageInput.value));pageInput.blur()}};
 const pages=node('span','/ —','reader-page-count');pages.setAttribute('aria-live','polite');
 const zoomLabel=node('span','100%','reader-zoom-label');
 const minus=tool('minus','缩小',()=>{zoom=Math.max(.5,zoom-.25);void paint()}),plus=tool('plus','放大',()=>{zoom=Math.min(3,zoom+.25);void paint()});
 const fitWidth=tool('width','适合宽度',()=>{fitMode='width';zoom=1;void paint()}),fitPage=tool('page','适合整页',()=>{fitMode='page';zoom=1;void paint()});
 const download=node('a',undefined,'reader-download');
 download.title='下载原文件';download.setAttribute('aria-label',download.title);
 download.append(readerIcon('download'),node('span',download.title));
 download.href='/api/attachments/'+encodeURIComponent(attachment.id);download.download=attachment.name||attachment.filename||'';
 const controls=[previous,next,pageInput,minus,plus,fitWidth,fitPage];controls.forEach(b=>b.disabled=true);
 const sizing=node('div',undefined,'reader-sizing'),paging=node('div',undefined,'reader-paging'),tools=node('div',undefined,'reader-panels');
 sizing.append(minus,plus,fitWidth,fitPage,zoomLabel);
 paging.append(previous,next,pageInput,pages);
 tools.append(reader.indexButton,reader.aiButton,download);
 toolbar.append(sizing,paging,tools);
 function go(value){if(!resource.pdf||!Number.isInteger(value)||value<1||value>resource.pdf.numPages){pageInput.value=String(pageNo);return}if(value!==pageNo){pageNo=value;reader.navigate();stage.scrollTop=0}void paint()}
 async function paint(){
  if(closed||failed)return;if(rendering){pending=true;return}rendering=true;armTimeout();controls.forEach(b=>b.disabled=true);
  try{
   const pdf=resource.pdf,bitmap=resource.bitmap;
   if(pdf){const paintedPage=pageNo,page=await pdf.getPage(paintedPage);if(closed||failed)return;const dpr=Math.min(2,Math.max(1,window.devicePixelRatio||1));const base=page.getViewport({scale:1});const widthFit=Math.min(1.5,Math.max(240,stage.clientWidth-48)/base.width),heightFit=Math.max(180,(stage.clientHeight||800)-48)/base.height;const fit=fitMode==='page'?Math.min(widthFit,heightFit):widthFit;const scale=Math.min(fit*zoom,Math.sqrt(8*1024*1024/(dpr*dpr*base.width*base.height)));const viewport=page.getViewport({scale});if(!Number.isFinite(viewport.width)||viewport.width<=0||viewport.height<=0||viewport.width*dpr>16384||viewport.height*dpr>16384)throw Error('无效页面尺寸');surface.classList.add('reader-pdf-sheet');surface.style.width=viewport.width+'px';surface.style.height=viewport.height+'px';surface.style.setProperty('--total-scale-factor',String(viewport.scale*viewport.userUnit));
    canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
    reader.clearLayer();renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:dpr===1?null:[dpr,0,0,dpr,0,0],annotationMode:0});await renderTask.promise;if(closed||failed)return;
    if(paintedPage===pageNo)void reader.paintText(page,viewport,paintedPage);else page.cleanup();
    pages.textContent=reader.pageCount(paintedPage);pageInput.max=String(pdf.numPages);pageInput.value=String(pageNo);zoomLabel.textContent=Math.round(scale*100)+'%';
   }else if(bitmap){canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);const widthFit=Math.min(1,Math.max(240,stage.clientWidth-48)/bitmap.width),heightFit=Math.max(180,(stage.clientHeight||800)-48)/bitmap.height;const fit=fitMode==='page'?Math.min(widthFit,heightFit):widthFit;canvas.style.width=Math.round(bitmap.width*fit*zoom)+'px';pages.textContent='/ 1';zoomLabel.textContent=Math.round(fit*zoom*100)+'%'}
   if(resource.info?.type==='text'){
    let pre=surface.querySelector('pre');
    if(!pre){pre=node('pre',resource.info.text);pre.style.whiteSpace='pre-wrap';pre.style.overflowWrap='anywhere';surface.replaceChildren(pre)}
    pre.style.fontSize=zoom+'em';pages.textContent='/ 1';zoomLabel.textContent=Math.round(zoom*100)+'%';
   }
   if(!closed&&!failed){if(restoreScroll){restoreScroll=false;stage.scrollTop=Number(position.top)||0;stage.scrollLeft=Number(position.left)||0}rememberPosition();status.hidden=true;clearTimeout(timer)}
  }catch{if(!closed&&!failed)fail('无法预览此附件，请下载查看')}finally{rendering=false;if(!closed&&!failed){controls.forEach(b=>b.disabled=false);previous.disabled=!resource.pdf||pageNo<=1;next.disabled=!resource.pdf||pageNo>=resource.pdf.numPages;pageInput.disabled=!resource.pdf;minus.disabled=zoom<=.5;plus.disabled=zoom>=3;fitWidth.setAttribute('aria-pressed',String(fitMode==='width'));fitPage.setAttribute('aria-pressed',String(fitMode==='page'));if(pending){pending=false;void paint()}}}
 }
 stage.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey||current!==session||closed||failed)return;e.preventDefault();session.zoomBy(e.deltaY<0?.25:-.25)},{passive:false});
 if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(current===session&&(resource.pdf||resource.bitmap))void paint()});resizeObserver.observe(stage)}
 try{await resource.ready;if(closed||failed)return;if(resource.pdf){pageNo=Math.min(pageNo,resource.pdf.numPages);reader.start(pages);if(requestedAnchor){const value=requestedAnchor;requestedAnchor=null;reader.locate(value)}}else pageNo=1;await paint()}catch(error){if(!closed&&!failed)fail(resource.passwordProtected?'加密 PDF 请下载后查看':error.name==='AbortError'?'预览已取消，请重试':error.message||'无法预览此附件，请下载查看')}
}
if(typeof window!=='undefined'){window.addEventListener('popstate',closePreview)}

/* Keep page indices canonical. PDF display labels are optional and never used as addresses. */
