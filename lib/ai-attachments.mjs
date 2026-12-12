import {getDocument} from 'pdfjs-dist/build/pdf.mjs';
import {WorkerMessageHandler} from 'pdfjs-dist/build/pdf.worker.mjs';
import {aiInput} from './ai-result.mjs';
import {inspect} from './attachment-inspect.mjs';
import {researchExcerpt, researchPage, sampleIndex} from './research-file-text.mjs';
globalThis.pdfjsWorker={WorkerMessageHandler};
export const EXTRACTION_VERSION='pdfjs-6.4.299-text-v1';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
const checkedInspect=(bytes,name)=>{try{return inspect(bytes,name)}catch(e){fail(e.message)}};
const textHash=text=>sha(new TextEncoder().encode(text));
export async function extractPDF(bytes,{maxPages=60,allowEmptyPages=false,samplePages=false}={}){
 maxPages=Math.max(1,Math.min(60,Number(maxPages)||60));
 const loading=getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:false,useWorkerFetch:false,useWasm:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,disableFontFace:true,stopAtErrors:true,verbosity:0});
 let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{void loading.destroy().catch(()=>{});reject(Object.assign(new Error('PDF 提取超时，请拆分文件后重试'),{status:408}))},20000)});
 try{return await Promise.race([timeout,(async()=>{const pdf=await loading.promise;if(!samplePages&&maxPages===60&&pdf.numPages>60)fail('PDF 超过 60 页，请拆分后再解析');let info={};try{const meta=await pdf.getMetadata(),dc=meta?.metadata;info={title:String(meta?.info?.Title||dc?.get?.('dc:title')||'').trim(),author:String(meta?.info?.Author||dc?.get?.('dc:creator')||'').trim()}}catch{}
 let text='',pageTitle='';const pageTexts=[];const end=Math.min(pdf.numPages,Math.floor(maxPages));
 for(let index=0;index<end;index++){
  const n=1+(samplePages?sampleIndex(index,end,pdf.numPages):index);
  const page=await pdf.getPage(n),content=await page.getTextContent();
  if(n===1&&!pageTitle){const noise=/^(arxiv:|\[?(cs|math|physics|q-bio|stat|eess)\.|doi\b|https?:|www\.|©|copyright|provided proper attribution|reproduce|permission|all rights|license|preprint)/i,sized=content.items.filter(i=>typeof i.str==='string'&&i.str.trim().length>1&&!noise.test(i.str.trim())&&Number.isFinite(i.height)&&i.height>0);if(sized.length){const largest=Math.max(...sized.map(i=>i.height)),titleItems=sized.filter(i=>i.height>=largest*.92);const candidate=titleItems.map(i=>i.str.trim()).join(' ').replace(/\s+/g,' ').trim();if(candidate.length<=300)pageTitle=candidate}}
  const t=content.items.map(i=>typeof i.str==='string'?i.str+(i.hasEOL?'\n':' '):'').join('').trim();if(!t){page.cleanup();if(allowEmptyPages)continue;fail(`PDF 第 ${n} 页没有可提取文字，可能是扫描件；请先提供文字版 PDF`)}pageTexts.push(samplePages?researchPage(n,t):{page:n,text:t});
  if(!samplePages){text+=`[第 ${n} 页]\n${t}\n`;if(text.length>100000)fail('附件文字超过 100,000 字符，请拆分后再解析')}page.cleanup()}
 if(samplePages)return {...researchExcerpt(pageTexts,end<pdf.numPages||pageTexts.length<end),pages:pdf.numPages};
 if(pageTitle)info={...info,pageTitle};
 return {text,pages:pdf.numPages,info,pageTexts};})()]);
 }catch(e){if(e.status)throw e;fail('PDF 无法提取文字（可能已加密、损坏或需要不支持的字体），请提供可复制文字的 PDF')}finally{clearTimeout(timer);await loading.destroy().catch(()=>{})}
}
export async function prepareAnalysis(E,owner,item){
 const refs=(item.attachments||[]).filter(ref=>ref.kind!=='link');if(refs.length>4)fail('每次最多解析 4 个附件，请拆分资料');
 const attachments=[],texts=[],images=[];let totalBytes=0,totalChars=0,pdfs=0,imageBytes=0;
 for(const ref of refs){
 const row=await E.DB.prepare('SELECT * FROM attachments WHERE id=? AND owner=? AND item_id=?').bind(ref.id,owner,item.id).first();
 if(!row||row.id!==ref.id||row.name!==ref.name||row.size!==ref.size)fail('附件记录已变化或不属于此条资料，请刷新后重试',409);
 totalBytes+=row.size;if(totalBytes>20*1024*1024)fail('本次附件合计超过 20 MB，请拆分资料');
 const object=await E.BUCKET.get(row.object_key);if(!object)fail('附件对象缺失，请重新上传',409);
 if(object.size!==undefined&&object.size!==row.size)fail('附件大小不匹配，请重新上传',409);
 const bytes=new Uint8Array(await object.arrayBuffer());if(bytes.byteLength!==row.size)fail('附件内容不完整，请重新上传',409);
 const ext=row.name.split('.').pop().toLowerCase();let mode,mime,text,pages;
 if(ext==='pdf'){if(++pdfs>2)fail('每次最多解析 2 个 PDF，请拆分资料');checkedInspect(bytes,row.name);mode='pdf_text';mime='application/pdf';({text,pages}=await extractPDF(bytes))}
 else if(['txt','md'].includes(ext)){mode='text';mime='text/plain';try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('文字附件必须使用 UTF-8 编码')};if(!text.trim()||/[\x00-\x08\x0e-\x1f]/.test(text))fail('附件不含有效的纯文字，请提供 UTF-8 TXT 或 Markdown')}
 else if(['png','jpg','jpeg'].includes(ext)){const info=checkedInspect(bytes,row.name);mode='image';mime=info.type;imageBytes+=bytes.length;if(imageBytes>5*1024*1024)fail('图片合计超过 5 MB，请压缩后上传');let binary='';for(let p=0;p<bytes.length;p+=32768)binary+=String.fromCharCode(...bytes.subarray(p,p+32768));images.push({mimeType:mime,base64:btoa(binary)})}
 else fail(`不支持解析附件「${row.name}」；请提供 PDF、UTF-8 TXT/Markdown、PNG 或 JPEG`);
 const manifest={id:row.id,name:row.name,size:row.size,mime,sha256:await sha(bytes),mode,extractionVersion:mode==='pdf_text'?EXTRACTION_VERSION:mode==='text'?'utf8-v1':'original-image-v1'};
 if(text!==undefined){totalChars+=text.length;if(totalChars>100000)fail('附件文字合计超过 100,000 字符，请拆分后再解析');Object.assign(manifest,{textChars:text.length,textSha256:await textHash(text),...(pages?{pages}:{})});texts.push({id:row.id,name:row.name,text})}
 attachments.push(manifest);
 }
 const metadata=aiInput(item);if(!metadata.abstract.trim()&&!attachments.length)fail('这条资料没有摘要或可解析附件，请先补充后再解析');
 const inputFingerprint='analysis-v2:'+await textHash(JSON.stringify({metadata,attachments}));
 return {metadata,attachments,texts,images,inputFingerprint,abstractTruncated:(item.abstract||'').length>20000};
}
export const publicPreparation=({metadata,attachments,inputFingerprint,abstractTruncated})=>({metadata,attachments,inputFingerprint,abstractTruncated});
