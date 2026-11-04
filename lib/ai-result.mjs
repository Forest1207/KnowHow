import {defaultTemplateText,renderTemplate} from './ai-template.mjs';
// Only explicit article metadata and verified attachments are model evidence.
// Personal notes, tags and links are never included.
export const metadataFields=['title','authors','date','type','doi','url','abstract'];
export const aiInput=item=>Object.fromEntries(metadataFields.map(k=>[k,k==='abstract'?(item[k]||'').slice(0,20000):item[k]||'']));
const canonical=item=>JSON.stringify({metadata:aiInput(item),attachments:(item.attachments||[]).map(a=>({id:a.id,name:a.name,size:a.size,mime:a.mime,createdAt:a.createdAt}))});
// Versioned non-security fingerprint. Change detection also compares the exact
// canonical input, so hash collisions cannot leave a changed result current.
export function inputFingerprint(item){let hash=14695981039346656037n;for(const byte of new TextEncoder().encode(canonical(item)))hash=BigInt.asUintN(64,(hash^BigInt(byte))*1099511628211n);return 'metadata-v2:'+hash.toString(16).padStart(16,'0')}
const copy=x=>JSON.parse(JSON.stringify(x));
export const metadataSnapshot=item=>Object.fromEntries(metadataFields.map(k=>[k,item[k]||'']));
export function invalidateAI(previous,next,now){
 next.ai=copy(previous.ai||{status:'not_connected'});
 next.aiHistory=copy(previous.aiHistory||[]);
 if(canonical(previous)===canonical(next)||previous.ai?.status!=='success')return next;
 next.aiHistory.unshift({capturedAt:now,metadata:metadataSnapshot(previous),ai:{...copy(previous.ai),inputFingerprint:previous.ai.inputFingerprint||inputFingerprint(previous)}});
 next.aiHistory=next.aiHistory.slice(0,20);
 next.ai={...next.ai,status:'stale',reason:'文章信息或附件已变化；保留的解析基于旧资料，请重新解析',inputFingerprint:previous.ai.inputFingerprint||inputFingerprint(previous),staleAt:now};
 return next;
}
// Call after validation on PUT. Imported/client AI evidence, provenance, and
// history are never trusted; manual metadata edits become explicit overrides.
export function reconcileManualItem(previous,next,now){
 if(!previous){next.ai={status:'not_connected'};next.aiHistory=[];next.versions=[];delete next.provenance;next.metadataOverrides=metadataFields.filter(k=>Boolean(next[k]));return next}
 next.versions=copy(previous.versions||[]);
 if(previous.provenance)next.provenance=copy(previous.provenance);else delete next.provenance;
 const changed=metadataFields.filter(k=>(previous[k]||'')!==(next[k]||''));
 next.metadataOverrides=[...new Set([...(previous.metadataOverrides||[]),...changed])];
 if(changed.length){next.versions.unshift({capturedAt:now,metadata:metadataSnapshot(previous)});next.versions=next.versions.slice(0,20)}
 return invalidateAI(previous,next,now);
}

export const reviewFields=['question','method','conclusions','contribution','limitations'];
// Version the instructions independently of the unchanged evidence fingerprint.
export const reviewPromptVersion='research-review-v3-original-summary';
export function reviewPrompt(item,prepared,templateText=defaultTemplateText){
 const input=aiInput(item),attachments=prepared?.attachments||[];
 if(!input.abstract.trim()&&!attachments.length)throw Object.assign(new Error('这条资料没有摘要或可解析附件，请先补充后再解析'),{status:400});
 const source=attachments.length?{metadata:input,attachments:attachments.map(a=>({...a,...(prepared.texts.find(t=>t.id===a.id)?{text:prepared.texts.find(t=>t.id===a.id).text}:{})}))}:input;
 return renderTemplate(templateText,source);
}
// A malformed or partial response stays available as escaped plain text. Never
// synthesize missing sections, coerce objects, or discard the original response.
export function parseReview(raw){
 if(typeof raw!=='string'||raw.length>64000)return null;
 let text=raw.trim();if(/^```(?:json)?\s*\n/i.test(text)&&/\n```$/.test(text))text=text.replace(/^```(?:json)?\s*\n/i,'').replace(/\n```$/,'');
 let v;try{v=JSON.parse(text)}catch{return null}
 const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
 const sentence=x=>typeof x==='string'&&x.trim().length>0&&x.length<=3000;
 if(!obj(v)||v.schemaVersion!==1||reviewFields.some(k=>!sentence(v[k])))return null;
 // Earlier summaries may include a reading recommendation. Preserve valid
 // legacy data without requiring it in the five-field summary format.
 if(v.reading!==undefined&&(!obj(v.reading)||!['值得精读','按需阅读','无法判断'].includes(v.reading.verdict)||!sentence(v.reading.reason)))return null;
 return {schemaVersion:1,...Object.fromEntries(reviewFields.map(k=>[k,v[k].trim()])),...(v.reading?{reading:{verdict:v.reading.verdict,reason:v.reading.reason.trim()}}:{})};
}
export function saveReview(item,result,now=result.at||new Date().toISOString(),prepared,template){
 const previous=item.ai;
 if(previous?.result){
  item.aiHistory=copy(item.aiHistory||[]);
  // A stale result was already captured with its original input before edit.
  const already=item.aiHistory.some(h=>h.ai.result===previous.result&&h.ai.at===previous.at&&h.ai.inputFingerprint===previous.inputFingerprint);
  if(!already)item.aiHistory.unshift({capturedAt:now,metadata:metadataSnapshot(item),ai:copy(previous)});
  item.aiHistory=item.aiHistory.slice(0,20);
 }
 const review=parseReview(result.result);
 item.ai={status:'success',...result,source:prepared?.attachments.length?'文章信息；'+[prepared.attachments.some(a=>a.mode==='pdf_text')?'PDF 提取文字（未读取图表和版式）':'',prepared.attachments.some(a=>a.mode==='text')?'纯文字附件':'',prepared.attachments.some(a=>a.mode==='image')?'原始图片':''].filter(Boolean).join('；'):'文章信息及摘要（无附件）',inputFingerprint:prepared?.inputFingerprint||inputFingerprint(item),input:aiInput(item),...(prepared?{attachments:copy(prepared.attachments)}:{}),reviewVersion:1,promptVersion:template?.version||reviewPromptVersion,...(template?{promptTemplate:{version:template.version,hash:template.hash,source:template.source,text:template.text}}:{}),reviewFormat:review?'structured':'plain_text',...(review?{review}:{} )};
 return item.ai;
}
