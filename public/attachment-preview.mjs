import {quoteSpanIndices} from './pdf-quote.153402290277f7d0.mjs';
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
 const reader=response.body.getReader(),chunks=[];let total=0;
 const expected=Number(response.headers.get('content-length'))||0;let reported=-1;
 try{while(true){if(signal.aborted)throw new DOMException('Aborted','AbortError');const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_BYTES)throw Error('附件超过 20 MB');chunks.push(value);if(onProgress){const percent=expected?Math.min(99,Math.floor(total*100/expected)):-1;if(percent!==reported){reported=percent;onProgress(total,expected)}}}const result=new Uint8Array(total);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length}return result}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}

const sessions=new Map(), thumbnails=new Set(), dormantTabs=new Map();
let shell=null, tabbar=null, libraryTab=null, windowTitle=null, readerWindow=null, current=null, owner=null, maximized=false;
const node=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n};
const button=(text,label,fn)=>{const b=node('button',text);b.type='button';b.title=label;b.setAttribute('aria-label',label);b.onclick=fn;return b};
function activeDocument(id){
 if(!owner)return;
 try{const key='knowhow-reader:'+owner;if(id)sessionStorage.setItem(key,id);else sessionStorage.removeItem(key)}catch{}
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
  // Fall back to the last-read document so a fresh browser session still
  // offers a one-click "continue reading" tab.
  if(!ids.length){const last=localStorage.getItem('knowhow-last-reader:'+owner);if(last)ids=[last]}
  for(const id of ids.slice(-5)){
   if(id===activeId||dormantTabs.has(id))continue;
   const file=options.findAttachment(id);if(!file)continue;
   const wrap=node('div',undefined,'reader-document-tab');
   const tab=button(file.name||file.filename,'继续阅读',()=>options.openAttachment(file));tab.setAttribute('role','tab');tab.setAttribute('aria-selected','false');
   wrap.append(tab,button('×','关闭文件',()=>{wrap.remove();dormantTabs.delete(id);rememberTabs()}));
   tabbar.append(wrap);dormantTabs.set(id,wrap);
  }
 }catch{}
}
function readPosition(owner,id){
 try{return JSON.parse(localStorage.getItem('knowhow-page:'+owner+':'+id))||{}}catch{return {}}
}
function readerMode(open){document.body.classList?.toggle('attachment-reader-open',open);if(shell){shell.className='attachment-reader'+(open?' is-reading':'')+(maximized?' reader-maximized':'');shell.hidden=!open}}
export function isPreviewOpen(){return Boolean(current&&shell&&!shell.hidden)}
export function showLibrary(){activeDocument(null);current?.suspend?.();current=null;readerMode(false);if(windowTitle)windowTitle.textContent='我的文库';for(const s of sessions.values()){s.panel.hidden=true;s.tab.setAttribute('aria-selected','false')}libraryTab?.setAttribute('aria-selected','true')}
 export function closePreview(){dormantTabs.clear();for(const dispose of [...thumbnails])dispose();for(const s of [...sessions.values()])s.close();shell?.remove();shell=tabbar=libraryTab=windowTitle=readerWindow=null;owner=null;maximized=false;readerMode(false)}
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
function activate(s){if(current!==s)current?.suspend?.();current=s;activeDocument(s.id);readerMode(true);if(windowTitle)windowTitle.textContent=s?.name||'文件阅读器';libraryTab.setAttribute('aria-selected','false');for(const entry of sessions.values()){entry.panel.hidden=entry!==s;entry.tab.setAttribute('aria-selected',String(entry===s))}s.paint?.()}
function makeResource(attachment,{userId,onExpired,onProgress,fetcher=fetch,loadPDF=()=>import('/pdfjs/pdf.mjs')}={}){
 const controller=new AbortController();let loading=null,bitmap=null,closed=false;
 const resource={controller,pdf:null,lib:null,bitmap:null,info:null,close(){if(closed)return;closed=true;controller.abort();bitmap?.close();bitmap=null;void loading?.destroy().catch(()=>{});resource.pdf=resource.bitmap=null;}};
 resource.ready=(async()=>{
  const response=await fetcher('/api/attachments/'+encodeURIComponent(attachment.id),{credentials:'same-origin',redirect:'manual',cache:'no-store',headers:{'X-PKM-User':userId},signal:controller.signal});
  if(response.status===401||response.type==='opaqueredirect'){onExpired?.();throw Error('登录已变化，请重新登录')}
  if(response.status===403||response.status===409){const detail=await response.json().catch(()=>null);if(detail?.code==='account_changed'||detail?.code==='authentication_required')onExpired?.();throw Error(detail?.error||'没有权限打开这个文件')}
  if(response.status===404)throw Error('这个附件已移除，或云端没有找到原文件');
  if(!response.ok)throw Error('附件无法读取，请重新打开资料');
  const bytes=await readLimited(response,controller.signal,onProgress);if(closed)throw new DOMException('Aborted','AbortError');
  const info=inspect(bytes,attachment.name||attachment.filename,(attachment.mime||'').toLowerCase());resource.info=info;
  if(info.type==='pdf'){
   const lib=await loadPDF();if(closed)throw new DOMException('Aborted','AbortError');lib.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.mjs';
   loading=lib.getDocument({data:bytes,isEvalSupported:false,enableXfa:false,useWasm:false,useWorkerFetch:false,disableFontFace:true,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,maxImageSize:MAX_PIXELS,canvasMaxAreaInBytes:32*1024*1024,disableAutoFetch:true,disableStream:true,disableRange:true,stopAtErrors:true,cMapUrl:'/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/pdfjs/standard_fonts/',wasmUrl:'/pdfjs/decoders/'});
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
 const resource=makeResource(attachment,{...options,onProgress:(read,total)=>{if(!disposed)status.textContent=total?'正在载入首页… '+Math.floor(read*100/total)+'%':'正在载入首页… '+(read/1048576).toFixed(1)+' MB'}});let disposed=false,renderTask=null;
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
 const panel=node('div',undefined,'reader-panel'),tabWrap=node('div',undefined,'reader-document-tab'),tab=button('▱ '+(attachment.name||attachment.filename||'附件'),'切换文件',()=>activate(session));tab.setAttribute('role','tab');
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
 const resource=makeResource(attachment,{...options,onProgress:(read,total)=>{if(!closed&&!failed)status.textContent=total?'正在载入… '+Math.floor(read*100/total)+'%':'正在载入… '+(read/1048576).toFixed(1)+' MB'}});
 const close=()=>{if(closed)return;closed=true;reader.dispose();clearTimeout(timer);resizeObserver?.disconnect();renderTask?.cancel();resource.close();canvas.width=canvas.height=0;panel.remove();tabWrap.remove();sessions.delete(id);rememberTabs();if(current===session)showLibrary();if(!sessions.size&&!dormantTabs.size){shell?.remove();shell=tabbar=libraryTab=null;readerMode(false)}};
 const reader=readerTools({work,stage,textLayer,marks,resource,attachment,options,go,currentPage:()=>pageNo});
 const session={id,jump(value){requestedAnchor=value;if(resource.pdf){reader.locate(value);requestedAnchor=null}},name:attachment.name||attachment.filename||'附件',panel,tab,close,failed:()=>failed,suspend:reader.suspend,paint:()=>{if(resource.pdf||resource.bitmap||resource.info?.type==='text')void paint()},goPage:v=>go(v),pageInfo:()=>({page:pageNo,pages:resource.pdf?.numPages||1}),zoomBy(delta){zoom=Math.min(3,Math.max(.5,zoom+delta));void paint()},focusSearch:()=>reader.focusSearch(),closePanels:()=>reader.closePanels()};sessions.set(id,session);rememberTabs();
 tabWrap.append(tab,button('×','关闭 '+(attachment.name||attachment.filename||'附件'),close));activate(session);
 const fail=message=>{if(closed||failed)return;failed=true;clearTimeout(timer);renderTask?.cancel();resource.close();canvas.width=canvas.height=0;status.hidden=false;status.textContent=message;status.setAttribute('role','alert');controls.forEach(b=>b.disabled=true);reader.dispose()};
 const armTimeout=()=>{clearTimeout(timer);timer=setTimeout(()=>fail('预览超时，请关闭后重试或下载'),30000)};armTimeout();
 const previous=button('⌃','上一页',()=>go(pageNo-1)),next=button('⌄','下一页',()=>go(pageNo+1));
 const pageInput=node('input');pageInput.type='number';pageInput.min='1';pageInput.value='1';pageInput.setAttribute('aria-label','页码');pageInput.onchange=()=>go(Number(pageInput.value));pageInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go(Number(pageInput.value));pageInput.blur()}};pageInput.onfocus=()=>pageInput.select();
 const pages=node('span','/ —','reader-page-count');pages.setAttribute('aria-live','polite');
 const zoomLabel=node('span','100%','reader-zoom-label');
 const minus=button('−','缩小',()=>{zoom=Math.max(.5,zoom-.25);void paint()}),plus=button('＋','放大',()=>{zoom=Math.min(3,zoom+.25);void paint()});
 const fitWidth=button('↔','适合宽度',()=>{fitMode='width';zoom=1;void paint()}),fitPage=button('▣','适合整页',()=>{fitMode='page';zoom=1;void paint()});
 const download=node('a','↓ 下载原文件','reader-download');download.href='/api/attachments/'+encodeURIComponent(attachment.id);download.download=attachment.name||attachment.filename||'';
 const controls=[previous,next,pageInput,minus,plus,fitWidth,fitPage];controls.forEach(b=>b.disabled=true);toolbar.append(minus,plus,fitWidth,fitPage,zoomLabel,node('span','','reader-separator'),previous,next,pageInput,pages,reader.indexButton,reader.aiButton,reader.graphButton,download);
 function go(value){if(!resource.pdf||!Number.isInteger(value)||value<1||value>resource.pdf.numPages){pageInput.value=String(pageNo);return}if(value!==pageNo){pageNo=value;reader.navigate();stage.scrollTop=0}void paint()}
 async function paint(){
  if(closed||failed)return;if(rendering){pending=true;return}rendering=true;armTimeout();controls.forEach(b=>b.disabled=true);
  try{
   const pdf=resource.pdf,bitmap=resource.bitmap;
   if(pdf){const paintedPage=pageNo,page=await pdf.getPage(paintedPage);if(closed||failed)return;const dpr=Math.min(2,Math.max(1,window.devicePixelRatio||1));const base=page.getViewport({scale:1});const widthFit=Math.min(1.5,Math.max(240,stage.clientWidth-48)/base.width),heightFit=Math.max(180,(stage.clientHeight||800)-48)/base.height;const fit=fitMode==='page'?Math.min(widthFit,heightFit):widthFit;const scale=Math.min(fit*zoom,Math.sqrt(8*1024*1024/(dpr*dpr*base.width*base.height)));const viewport=page.getViewport({scale});if(!Number.isFinite(viewport.width)||viewport.width<=0||viewport.height<=0||viewport.width*dpr>16384||viewport.height*dpr>16384)throw Error('无效页面尺寸');surface.classList.add('reader-pdf-sheet');surface.style.width=viewport.width+'px';surface.style.height=viewport.height+'px';surface.style.setProperty('--total-scale-factor',String(viewport.scale*viewport.userUnit));
    canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
    reader.clearLayer();renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:dpr===1?null:[dpr,0,0,dpr,0,0],annotationMode:0});await renderTask.promise;if(closed||failed)return;
    if(paintedPage===pageNo)void reader.paintText(page,viewport,paintedPage);else page.cleanup();
    pages.textContent=reader.pageLabel(paintedPage)+' / '+pdf.numPages;pageInput.max=String(pdf.numPages);pageInput.value=String(pageNo);zoomLabel.textContent=Math.round(scale*100)+'%';
   }else if(bitmap){canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);const widthFit=Math.min(1,Math.max(240,stage.clientWidth-48)/bitmap.width),heightFit=Math.max(180,(stage.clientHeight||800)-48)/bitmap.height;const fit=fitMode==='page'?Math.min(widthFit,heightFit):widthFit;canvas.style.width=Math.round(bitmap.width*fit*zoom)+'px';pages.textContent='/ 1';zoomLabel.textContent=Math.round(fit*zoom*100)+'%'}
   if(resource.info?.type==='text'){
    let pre=surface.querySelector('pre');
    if(!pre){pre=node('pre',resource.info.text);pre.style.whiteSpace='pre-wrap';pre.style.overflowWrap='anywhere';surface.replaceChildren(pre)}
    pre.style.fontSize=zoom+'em';pages.textContent='/ 1';zoomLabel.textContent=Math.round(zoom*100)+'%';
   }
   if(!closed&&!failed){if(restoreScroll){restoreScroll=false;stage.scrollTop=Number(position.top)||0;stage.scrollLeft=Number(position.left)||0}rememberPosition();status.hidden=true;clearTimeout(timer)}
  }catch{if(!closed&&!failed)fail('无法预览此附件，请下载查看')}finally{rendering=false;if(!closed&&!failed){controls.forEach(b=>b.disabled=false);previous.disabled=!resource.pdf||pageNo<=1;next.disabled=!resource.pdf||pageNo>=resource.pdf.numPages;pageInput.disabled=!resource.pdf;minus.disabled=zoom<=.5;plus.disabled=zoom>=3;fitWidth.setAttribute('aria-pressed',String(fitMode==='width'));fitPage.setAttribute('aria-pressed',String(fitMode==='page'));if(pending){pending=false;void paint()}}}
 }
 stage.onkeydown=e=>{if(e.key==='PageDown'){e.preventDefault();go(pageNo+1)}else if(e.key==='PageUp'){e.preventDefault();go(pageNo-1)}};
 stage.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();session.zoomBy(e.deltaY<0?.25:-.25)},{passive:false});
 if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(current===session&&(resource.pdf||resource.bitmap))void paint()});resizeObserver.observe(stage)}
 try{await resource.ready;if(closed||failed)return;if(resource.pdf){pageNo=Math.min(pageNo,resource.pdf.numPages);reader.start(pages);if(requestedAnchor){const value=requestedAnchor;requestedAnchor=null;reader.locate(value)}}else pageNo=1;await paint()}catch(error){if(!closed&&!failed)fail(resource.passwordProtected?'加密 PDF 请下载后查看':error.name==='AbortError'?'预览已取消，请重试':error.message||'无法预览此附件，请下载查看')}
}
if(typeof window!=='undefined'){window.addEventListener('popstate',closePreview)}

/* Reader-wide keyboard shortcuts. Arrow/Page/Home/End paging is suppressed
   while typing in a field; Ctrl/⌘+F and Escape stay available. */
if(typeof document!=='undefined')document.addEventListener('keydown',e=>{
 if(!current||!shell||shell.hidden)return;
 if(document.querySelector?.('dialog[open]'))return;
 const mod=e.ctrlKey||e.metaKey;
 if(mod&&(e.key==='f'||e.key==='F')){e.preventDefault();current.focusSearch?.();return}
 if(e.key==='Escape'){
  if(current.closePanels?.())return;
  if(maximized){maximized=false;readerMode(true);return}
  showLibrary();return;
 }
 if(mod&&(e.key==='='||e.key==='+'||e.key==='-')){e.preventDefault();current.zoomBy?.(e.key==='-'?-.25:.25);return}
 const target=e.target,editing=target&&(target.tagName==='INPUT'||target.tagName==='TEXTAREA'||target.tagName==='SELECT'||target.isContentEditable);
 if(editing||mod||e.altKey)return;
 const info=current.pageInfo?.();
 if(!info||info.pages<=1)return;
 if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();current.goPage?.(info.page-1)}
 else if(e.key==='ArrowRight'||e.key==='PageDown'){e.preventDefault();current.goPage?.(info.page+1)}
 else if(e.key==='Home'){e.preventDefault();current.goPage?.(1)}
 else if(e.key==='End'){e.preventDefault();current.goPage?.(info.pages)}
});

/* Keep page indices canonical. PDF display labels are optional and never used as addresses. */
function readerTools({work,stage,textLayer,marks,resource,attachment,options,go,currentPage}){
 const index=node('aside',undefined,'reader-index'),aid=node('aside',undefined,'reader-assist');
 index.hidden=aid.hidden=true;work.prepend(index);work.append(aid);
 const indexButton=button('导航','目录和全文搜索',()=>toggle(index,indexButton));
 const aiButton=button('阅读助手','选文翻译和问答',()=>{capture();toggle(aid,aiButton)});
 let graphUI=null;
 const graphButton=button('证据图','PaperGraph 论文证据图',async()=>{
  if(waiting()||graphUI||graphButton.disabled)return;
  graphButton.disabled=true;
  try{
   const {attachPapergraph}=await import('/papergraph/reader.mjs');
   if(waiting())return;
   graphUI=attachPapergraph({work,resource,attachment,owner:options.userId,openModel:options.papergraph,locate});
   graphButton.replaceWith(graphUI.trigger);graphUI.trigger.click();
  }catch{if(!waiting()){graphButton.disabled=false;graphButton.title='无法载入证据图，点击重试'}}
 });
 graphButton.className='reader-tool-button';graphButton.hidden=true;graphButton.disabled=true;
 for(const b of [indexButton,aiButton]){b.className='reader-tool-button';b.disabled=true;b.setAttribute('aria-expanded','false')}
 function toggle(panel,trigger){const other=panel===index?aid:index;if(!panel.hidden){panel.hidden=true}else{if(!other.hidden){other.hidden=true;(other===index?indexButton:aiButton).setAttribute('aria-expanded','false')}panel.hidden=false}trigger.setAttribute('aria-expanded',String(!panel.hidden))}
 let disposed=false,scan=0,inputTimer=0,labels=null,layer=null,layerNonce=0,painted=null,selection=null,anchor=null,anchorJump=false,job=null;
 const pageLabel=n=>labels?.[n-1]&&labels[n-1]!==String(n)?labels[n-1]+'（第 '+n+' 页）':'第 '+n+' 页';
 const normalized=t=>String(t).normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();
 const hint=(message,cls='reader-hint')=>node('p',message,cls);
 const search=node('input');search.type='search';search.placeholder='搜索全文';search.setAttribute('aria-label','搜索 PDF 文本');
 const findStatus=hint('');findStatus.setAttribute('role','status');const hitList=node('div',undefined,'reader-hit-list'),outline=node('div',undefined,'reader-outline');
 const previous=button('↑','上一个搜索结果',()=>jump(-1)),next=button('↓','下一个搜索结果',()=>jump(1));previous.disabled=next.disabled=true;
 const searchbar=node('div',undefined,'reader-searchbar');searchbar.append(search,previous,next);index.append(searchbar,findStatus,hitList,node('strong','目录'),outline);
 const selectionBox=hint('选中文字可围绕选文提问，未选择时使用本页。');const clearSelection=button('清除选文','清除选文，改用本页',()=>{setSelection(null);selectButton.hidden=true});const copy=button('复制原文','复制选中文字',()=>copyText(selection?.text));
 const quote=button('复制引文','复制原文出处',()=>{if(selection)void copyText('“'+selection.text+'”\n'+(attachment.name||attachment.filename||'PDF')+' · '+pageLabel(selection.page))});
 const excerptNotes=new Map();
 const evidence=button('保存为项目证据','将选文关联到研究问题',()=>{if(selection)options.saveExcerpt?.({...selection})});
 const excerptNote=button('保存摘录笔记','保留原文与页码',()=>{if(!selection||!options.noteAction)return;const target='knowhow-source:'+encodeURIComponent(JSON.stringify({id:attachment.id,page:selection.page,rects:selection.rects})).replace(/[()]/g,c=>'%'+c.charCodeAt(0).toString(16));const body='# '+(attachment.name||attachment.filename||'PDF 摘录')+'\n\n'+selection.text.split('\n').map(l=>'> '+l).join('\n')+'\n\n[第 '+selection.page+' 页]('+target+')';let action=excerptNotes.get(body);if(!action){action=options.noteAction(body);excerptNotes.set(body,action)}result.replaceChildren(action);if(!action.disabled)action.click()});
 const translate=button('翻译选文','翻译选中文字',()=>void translateText(false));
 const bilingual=button('翻译本页','显示本页双语',()=>void translateText(true));
 const language=node('select');language.setAttribute('aria-label','译文语言');for(const [value,label] of [['zh','简体中文'],['en','English']]){const opt=node('option',label);opt.value=value;language.append(opt)}
 const question=node('textarea');question.rows=2;question.maxLength=1000;question.placeholder='问选文或本页';question.setAttribute('aria-label','阅读问题');
 const ask=button('提问','基于选文或本页提问',()=>void askText());
 const result=node('div',undefined,'reader-assist-result');result.setAttribute('aria-live','polite');
 const heading=node('div',undefined,'reader-assist-heading');
 const closeAssistant=button('×','关闭阅读助手',()=>{if(!aid.hidden)toggle(aid,aiButton);aiButton.focus()});
 heading.append(node('strong','阅读助手'),closeAssistant);
 const source=node('section',undefined,'reader-assist-source');
 const sourceHeading=node('div',undefined,'reader-assist-heading');sourceHeading.append(node('span','阅读范围'),clearSelection);source.append(sourceHeading,selectionBox);
 const composer=node('section',undefined,'reader-assist-section');composer.append(node('strong','理解原文'),question,ask);ask.classList.add('reader-primary');
 const translation=node('details',undefined,'reader-assist-section');translation.append(node('summary','翻译'));
 const translateActions=node('div',undefined,'reader-assist-actions');translateActions.append(language,translate,bilingual);translation.append(translateActions);
 const excerpts=node('details',undefined,'reader-assist-section');excerpts.append(node('summary','摘录与引用'));
 const actions=node('div',undefined,'reader-assist-actions');actions.append(excerptNote,evidence,copy,quote);excerpts.append(actions);
 aid.append(heading,source,composer,translation,excerpts,result);
 let hits=[],hitIndex=-1,notedSearch='',pageCache=new Map();
 const sessionSignal=resource.controller.signal;
 const waiting=()=>disposed||sessionSignal.aborted;
 async function copyText(t){if(!t)return;try{await navigator.clipboard.writeText(t);if(!disposed)selectionBox.textContent='已复制'}catch{if(!disposed)selectionBox.textContent='无法复制，请使用系统复制'}}
 function setSelection(value){selection=value;selectionBox.textContent=value?value.text.slice(0,220)+(value.text.length>220?'…':''):'选中文字可围绕选文提问，未选择时使用本页。';if(value?.text.length>18000)selectionBox.append(document.createTextNode(' · 翻译或问答请缩短选文'));updateControls()}
 function updateControls(){const hasText=painted?.page===currentPage()&&painted.spans?.length,supportedSelection=selection&&selection.text.length<=18000;copy.disabled=quote.disabled=clearSelection.disabled=!selection;excerptNote.disabled=!selection||!options.noteAction;evidence.disabled=!selection||selection.text.length>2000||!options.saveExcerpt;translate.disabled=!options.assist||!supportedSelection||!!job;bilingual.disabled=!options.assist||!hasText||!!job;ask.disabled=!options.assist||!(selection?supportedSelection:hasText)||!question.value.trim()||!!job}
 question.oninput=updateControls;updateControls();
 const selectButton=button('选文','打开选中文本工具',()=>{capture();if(aid.hidden)toggle(aid,aiButton)});selectButton.className='reader-selection-button';selectButton.hidden=true;work.append(selectButton);
 function capture(){
  if(waiting()||!painted||painted.page!==currentPage())return;
  const active=document.getSelection?.();if(!active||!active.rangeCount||active.isCollapsed||!textLayer.contains(active.anchorNode)||!textLayer.contains(active.focusNode))return;
  const range=active.getRangeAt(0),text=active.toString().trim();if(!text||text.length>24000)return;
  const base=marks.getBoundingClientRect(),vp=painted.viewport;
  const rects=[...range.getClientRects()].slice(0,100).filter(r=>r.width>0&&r.height>0).map(r=>[...vp.convertToPdfPoint(r.left-base.left,r.top-base.top),...vp.convertToPdfPoint(r.right-base.left,r.bottom-base.top)]);
  setSelection({page:painted.page,text,rects});selectButton.hidden=false;
 }
 stage.addEventListener('pointerup',()=>queueMicrotask(capture));stage.addEventListener('keyup',capture);
 function clearLayer(){++layerNonce;layer?.cancel();layer=null;painted=null;textLayer.replaceChildren();marks.replaceChildren();selectButton.hidden=true;updateControls()}
 function suspend(){if(job){const old=job;job=null;old.controller.abort();result.replaceChildren(...old.previous);updateControls()}}
 function navigate(){if(anchor?.page!==currentPage())anchorJump=false;clearLayer();suspend();setSelection(null);result.replaceChildren()}
 async function paintText(page,viewport,n){
  if(waiting()||n!==currentPage())return;const nonce=layerNonce;
  try{
   const local=new resource.lib.TextLayer({textContentSource:page.streamTextContent({includeMarkedContent:true}),container:textLayer,viewport});
   layer=local;await local.render();
   if(waiting()||nonce!==layerNonce||n!==currentPage())return;
   painted={page:n,viewport,spans:local.textDivs,strings:local.textContentItemsStr};
   drawMarks(anchorJump);updateControls();
  }catch{if(!waiting()&&nonce===layerNonce){textLayer.replaceChildren();marks.replaceChildren();updateControls()}}
  finally{try{page.cleanup()}catch{}}
 }
 function markRect(x,y,w,h,first=false){if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return null;const box=node('div',undefined,'reader-mark'+(anchor?.searchRanges?' reader-search-mark':'')+(first?' is-primary':''));Object.assign(box.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});marks.append(box);return box}
 function drawMarks(scroll=false){
  marks.replaceChildren();if(!painted||!anchor||anchor.page!==painted.page)return;const base=marks.getBoundingClientRect();if(!base.width||!base.height)return;
  if(anchor.quote&&!anchor.indices)anchor={...anchor,indices:quoteSpanIndices(painted.strings,anchor.quote)};
  let first=null;
  if(anchor.rects?.length){for(const [a,b,c,d] of anchor.rects){const [x1,y1]=painted.viewport.convertToViewportPoint(a,b),[x2,y2]=painted.viewport.convertToViewportPoint(c,d);const box=markRect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1),!first);first||=box}}
  else if(Array.isArray(anchor.indices)){for(const i of anchor.indices){
   const span=painted.spans[i],match=anchor.searchRanges?.find(hit=>hit.index===i);if(!span)continue;
   let rects=[];
   if(match&&span.textContent===match.text&&span.firstChild?.nodeType===3&&span.firstChild.length===match.text.length){const range=document.createRange();range.setStart(span.firstChild,match.start);range.setEnd(span.firstChild,match.end);rects=[...range.getClientRects()].filter(r=>r.width&&r.height)}
   if(!rects.length)rects=[span.getBoundingClientRect()];
   for(const r of rects){const box=markRect(r.left-base.left,r.top-base.top,r.width,r.height,!first);first||=box}
  }}
  if(scroll&&first){anchorJump=false;const r=first.getBoundingClientRect(),s=stage.getBoundingClientRect();stage.scrollTop+=r.top-s.top-stage.clientHeight/3;stage.scrollLeft+=r.left-s.left-stage.clientWidth/4}
 }
 function locate(value){anchor=value;anchorJump=true;if(currentPage()!==value.page)go(value.page);else drawMarks(true)}
 function renderHits(){
  hitList.replaceChildren();previous.disabled=next.disabled=!hits.length;
  for(const [i,h] of hits.slice(0,160).entries()){const b=button(pageLabel(h.page)+' · '+h.preview,'跳转搜索结果',()=>choose(i));const offset=h.previewOffset;b.replaceChildren(document.createTextNode(pageLabel(h.page)+' · '+h.preview.slice(0,offset)),node('mark',h.preview.slice(offset,offset+h.previewLength),'reader-search-hit'),document.createTextNode(h.preview.slice(offset+h.previewLength)));b.setAttribute('aria-current',String(i===hitIndex));hitList.append(b)}
 }
 function choose(i){if(!hits.length)return;hitIndex=(i+hits.length)%hits.length;locate(hits[hitIndex]);renderHits()}
 function jump(delta){choose(hitIndex<0?(delta<0?hits.length-1:0):hitIndex+delta)}
 search.oninput=()=>{clearTimeout(inputTimer);const seq=++scan;inputTimer=setTimeout(()=>void find(seq),220)};
 search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(normalized(search.value)===notedSearch&&hits.length)jump(e.shiftKey?-1:1);else{clearTimeout(inputTimer);void find(++scan)}}};
 async function pageData(n){
  if(pageCache.has(n))return pageCache.get(n);const page=await resource.pdf.getPage(n),content=await page.getTextContent();
  const items=content.items.filter(item=>typeof item.str==='string');
  if(pageCache.size<60&&items.length<3000)pageCache.set(n,items);return items;
 }
 function pdfSearchOffsets(original,folded){
  const map=[];let start=0,pending=null;
  for(const part of original.match(/\P{M}\p{M}*|\p{M}+/gu)||[]){
   const end=start+part.length;
   for(const ch of part.normalize('NFKC').toLowerCase()){
    if(/\s/u.test(ch)){if(map.length)pending=pending?[pending[0],end]:[start,end];continue}
    if(pending){map.push(pending);pending=null}
    for(let n=ch.length;n>0;n--)map.push([start,end]);
   }
   start=end;
  }
  return map.length===folded.length?map:null;
 }
 function matching(items,key,page){
  const found=[];let flat='',mapping=[],runs=[],prev=null;
  function flush(){
   for(let i=0;(i=flat.indexOf(key,i))>=0&&found.length<36;i+=Math.max(1,key.length)){
    const indices=[...new Set(mapping.slice(i,i+key.length).filter(Number.isInteger))];
    if(indices.length){const previewStart=Math.max(0,i-22),searchRanges=[];
     for(const run of runs){const start=Math.max(0,i-run.start),end=Math.min(run.value.length,i+key.length-run.start);if(start>=end)continue;const offsets=pdfSearchOffsets(run.text,run.value);if(offsets)searchRanges.push({index:run.index,text:run.text,start:offsets[start][0],end:offsets[end-1][1]})}
     found.push({page,indices,searchRanges,preview:flat.slice(previewStart,i+key.length+48),previewOffset:i-previewStart,previewLength:key.length});
    }
   }
   flat='';mapping=[];runs=[];
  }
  for(const [index,item] of items.entries()){
   const [a,b,,,x,y]=item.transform||[],sameLine=prev&&Math.abs(y-prev.y)<=Math.max(2,Math.abs(a||b||2)*.45);
   // Never match across a column gap or across lines of uncertain reading order.
   if(prev&&(!sameLine||x<prev.x-2||x>prev.end+Math.max(12,Math.abs(a||b||0)*1.2)))flush();
   const v=normalized(item.str);if(v){if(flat){flat+=' ';mapping.push(index)}runs.push({index,start:flat.length,value:v,text:item.str});flat+=v;for(let z=0;z<v.length;z++)mapping.push(index)}
   prev={x,y,end:x+(item.width||0)};if(item.hasEOL)flush();
  }
  flush();return found;
 }
 async function find(seq){
  if(waiting()||seq!==scan)return;hits=[];hitIndex=-1;anchor=null;anchorJump=false;drawMarks();renderHits();
  const key=normalized(search.value).slice(0,180);notedSearch=key;if(!key){findStatus.textContent='';return}
  findStatus.textContent='搜索中…';let missing=0,capped=false;const pdf=resource.pdf;
  for(let n=1;n<=pdf.numPages;n++){
   if(waiting()||seq!==scan)return;
   try{const items=await pageData(n);if(waiting()||seq!==scan)return;hits.push(...matching(items,key,n));if(hits.length>=160){hits=hits.slice(0,160);capped=true;break}}
   catch{missing++}
   if(n%12===0){findStatus.textContent='已查 '+n+' / '+pdf.numPages+' 页';await new Promise(resolve=>setTimeout(resolve,0))}
  }
  if(waiting()||seq!==scan)return;findStatus.textContent=hits.length+(capped?'+':'')+' 处'+(missing?' · '+missing+' 页无法读取':'');renderHits();
 }
 let outlineBudget=400;function renderOutline(entries,parent,depth=0){if(depth>7)return;for(const entry of entries){if(outlineBudget--<=0)return;
  const row=node('div',undefined,'reader-outline-entry');
  if(entry.dest){const b=button(entry.title||'未命名小节','跳转 '+(entry.title||'小节'),async()=>{try{const pdf=resource.pdf,dest=typeof entry.dest==='string'?await pdf.getDestination(entry.dest):entry.dest;if(waiting()||!Array.isArray(dest))return;const index=Number.isInteger(dest[0])?dest[0]:await pdf.getPageIndex(dest[0]);if(!waiting()){anchor=null;anchorJump=false;go(index+1);stage.scrollTop=0}}catch{}});row.append(b)}
  else row.append(node('span',entry.title||'未命名小节'));
  if(entry.items?.length)renderOutline(entry.items,row,depth+1);parent.append(row);
 }}
 function start(pageCounter){
  indexButton.disabled=aiButton.disabled=graphButton.disabled=false;graphButton.hidden=!options.papergraph;
  const pdf=resource.pdf;
  void pdf.getPageLabels().then(values=>{if(waiting()||!Array.isArray(values))return;labels=values;pageCounter.textContent=pageLabel(currentPage())+' / '+pdf.numPages;if(hits.length)renderHits()}).catch(()=>{});
  void pdf.getOutline().then(entries=>{if(waiting())return;if(entries?.length)renderOutline(entries,outline);else outline.append(hint('没有内嵌目录'))}).catch(()=>{if(!waiting())outline.append(hint('无法读取目录'))});
 }
 function spansForPage(){
  const segments=[];
  if(!painted||painted.page!==currentPage())return {segments,partial:false};
  const strings=painted.strings;let group=[],parts=[],len=0,total=0,partial=false;
  function flush(){if(!group.length)return;segments.push({id:'S'+(segments.length+1),text:parts.join(' '),page:painted.page,indices:group});group=[];parts=[];len=0}
  for(let i=0;i<strings.length;i++){
   const t=String(strings[i]||'').trim();if(!t)continue;
   for(let cursor=0;cursor<t.length;){
    if(total>=17500||segments.length>=24){partial=true;break}
    if(len>=1350)flush();
    if(segments.length>=24){partial=true;break}
    const limit=Math.min(t.length-cursor,17500-total,1500-len-(parts.length?1:0));
    if(limit<=0){flush();continue}
    parts.push(t.slice(cursor,cursor+limit));group.push(i);len+=limit+1;total+=limit+1;cursor+=limit;
   }
   if(partial)break;
  }
  flush();return {segments,partial};
 }
 const excerpt=()=>selection&&selection.text.length<=18000?[{id:'S1',text:selection.text,page:selection.page,rects:selection.rects}]:[];
 async function request(payload,segments,show){
  if(!options.assist||job||!segments.length)return;const controller=new AbortController(),id={controller,previous:[...result.childNodes]};job=id;updateControls();result.replaceChildren(hint('处理中…'),button('取消','取消本次阅读请求',suspend));
  try{const reply=await options.assist({...payload,segments:segments.map(({id,text})=>({id,text}))},controller.signal);
   if(waiting()||job!==id)return;const out=typeof reply?.result==='string'?reply.result.trim():'';if(!out)throw Error('模型没有返回正文');show(out);
  }catch(error){if(!waiting()&&job===id)result.replaceChildren(hint(error.message||'请求未完成','reader-hint reader-assist-error'),button('重试','重新发送本次阅读请求',()=>request(payload,segments,show)))}
  finally{if(job===id){job=null;updateControls()}}
 }
 function keepAnswer(title,out,sources){
  if(!options.noteAction)return;
  const sections=sources.map(s=>{
   const anchor={page:s.page,...(s.rects?{rects:s.rects}:{indices:s.indices})};
   const target='knowhow-source:'+encodeURIComponent(JSON.stringify({id:attachment.id,...anchor})).replace(/[()]/g,c=>'%'+c.charCodeAt(0).toString(16));
   return '['+s.id+' · 第 '+s.page+' 页]('+target+')\n\n'+s.text.split('\n').map(line=>'> '+line).join('\n');
  });
  const body=['# '+title,out,'## '+(attachment.name||attachment.filename||'来源文档'),...sections].join('\n\n');
  result.append(options.noteAction(body));
 }
 async function translateText(all){
  const {segments:parts,partial}=all?spansForPage():{segments:excerpt(),partial:false};if(!parts.length)return;
  const text=parts.map(s=>s.text).join('\n\n').slice(0,18000),location={...parts[0],indices:all?parts.flatMap(s=>s.indices):parts[0].indices};
  await request({operation:'translate',targetLanguage:language.value},[{id:'S1',text}],out=>{
   const header=button(pageLabel(location.page),'定位译文原文',()=>locate(location)),pairs=node('div',undefined,'reader-bilingual');
   for(const [title,value] of [[partial?'本页原文节选':all?'本页原文':'选文原文',text],['译文',out]]){const pane=node('section');pane.append(node('strong',title),node('p',value));pairs.append(pane)}
   result.replaceChildren(header,...(partial?[hint('本页文字较多，只翻译了可传入的前段')]:[]),pairs);keepAnswer('译文',out,[{...location,id:'S1',text}]);
  });
 }
 async function askText(){
  const q=question.value.trim();if(!q)return;const {segments,partial}=selection?{segments:excerpt(),partial:false}:spansForPage();
  await request({operation:'ask',question:q},segments,out=>{
   const text=node('div',undefined,'reader-reply'),re=/\[(S[1-9]\d{0,2})\]/g;let last=0;
   for(const m of out.matchAll(re)){text.append(document.createTextNode(out.slice(last,m.index)));const source=segments.find(s=>s.id===m[1]);if(source){const b=button('['+source.id+']','定位证据：'+pageLabel(source.page),()=>locate(source));b.className='reader-citation';text.append(b)}else text.append(document.createTextNode(m[0]));last=m.index+m[0].length}
   text.append(document.createTextNode(out.slice(last)));result.replaceChildren(...(partial?[hint('本页文字较多，回答仅依据前段')]:[]),text);
   const cited=new Set([...out.matchAll(/\[(S[1-9]\d{0,2})\]/g)].map(m=>m[1]));
   const valid=segments.filter(s=>cited.has(s.id));
   if(!valid.length)result.append(hint('回答未标注可定位的原文片段'));
   keepAnswer(q,valid.length?out:out+'\n\n本回答未标注可定位的原文片段。',valid);
  });
 }
 function focusSearch(){if(indexButton.disabled)return;if(index.hidden)toggle(index,indexButton);search.focus();search.select()}
 function closePanels(){let closedAny=false;for(const [panel,trigger] of [[index,indexButton],[aid,aiButton]]){if(!panel.hidden){panel.hidden=true;trigger.setAttribute('aria-expanded','false');closedAny=true}}return closedAny}
 function dispose(){disposed=true;graphUI?.dispose();++scan;clearTimeout(inputTimer);job?.controller.abort();job=null;pageCache.clear();clearLayer();indexButton.disabled=aiButton.disabled=true}
 return {indexButton,aiButton,graphButton,locate,clearLayer,navigate,start,paintText,pageLabel,dispose,suspend,focusSearch,closePanels};
}
