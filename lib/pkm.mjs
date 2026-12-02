import {validateCanvasTextRecords} from './canvas-text.mjs';
import {validateCanvasShapeRecords,isCanvasShape} from './canvas-shapes.mjs';
import {validateCanvasMembership} from './canvas-membership.mjs';
import {validateCanvasSourceRecords} from './canvas-source.mjs';
import {normalizeJournalIssn} from './crossref.mjs';
import {validateRequestSetting} from './ai-request-template.mjs';
import {validateTemplateSetting} from './ai-template.mjs';
import {metadataFields,metadataSnapshot,invalidateAI,parseReview} from './ai-result.mjs';
export const emptyState=()=>({schemaVersion:2,topics:[],edges:[],items:[],collections:[],subscriptions:[],runs:[],discovery:{candidates:[]},canvasGroups:[]});
const fail=m=>{throw Object.assign(new Error(m),{status:400})};
const str=(s,n=50000)=>typeof s==='string'&&s.length<=n;
const url=s=>{if(!s)return true;try{return ['https:','http:'].includes(new URL(s).protocol)}catch{return false}};
export const doi=s=>String(s||'').trim().replace(/^https?:\/\/(dx\.)?doi.org\//i,'').replace(/^doi:\s*/i,'').toLowerCase();
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const relations=new Set(['补充','挑战','迁移','前置']);
const day=s=>str(s,10)&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const instant=s=>str(s,40)&&/^\d{4}-\d{2}-\d{2}T/.test(s)&&Number.isFinite(Date.parse(s))&&day(s.slice(0,10));
const count=n=>Number.isSafeInteger(n)&&n>=0;
function validateProject(project){
 if(!record(project)||!Array.isArray(project.questions)||!Array.isArray(project.records)||project.questions.length>500||project.records.length>3000)fail('研究项目数据无效');
 const questions=identities(project.questions);identities(project.records);
 for(const q of project.questions)if(!['question','gap'].includes(q.kind)||!['未开始','研究中','已有结论','仍有争议'].includes(q.status)||!str(q.text,100000)||!q.text.trim())fail('研究问题无效');
 for(const r of project.records){
  if(!questions.has(r.questionId)||!['item','note','claim','evidence','task'].includes(r.kind)||!str(r.text,30000)||!r.text.trim())fail('项目记录或问题关联无效');
  if(['item','note'].includes(r.kind)&&(!str(r.sourceId,200)||!r.sourceId))fail('项目资料引用无效');
  if(r.sources!==undefined&&(!Array.isArray(r.sources)||r.sources.length>32||r.sources.some(s=>!record(s)||!str(s.title,500)||(s.quote!==undefined&&!str(s.quote,2000))||!str(s.url,4000)||!url(s.url))))fail('项目证据来源无效');
  if(r.kind==='evidence'&&!r.sources?.length)fail('证据需要来源');
 }
}
export const MAX_COLLECTION_DEPTH=8;
export function validateCollectionHierarchy(collections){
 if(!Array.isArray(collections)||collections.length>10000)fail('分类列表无效');
 const ids=identities(collections),byId=new Map(collections.map(c=>[c.id,c]));
 for(const c of collections){
  if(c.parentId===undefined||c.parentId===null)continue;
  if(!str(c.parentId,200)||!c.parentId.trim()||!ids.has(c.parentId))fail('上级分类不存在');
  if(c.parentId===c.id)fail('分类不能作为自己的上级');
 }
 for(const c of collections){
  const path=new Set();let current=c;
  while(current){
   if(path.has(current.id))fail('分类层级不能形成循环');
   path.add(current.id);
   if(path.size>MAX_COLLECTION_DEPTH)fail(`分类层级不能超过 ${MAX_COLLECTION_DEPTH} 层`);
   current=current.parentId==null?undefined:byId.get(current.parentId);
  }
 }
 return collections;
}
export function normalizeLinkedAttachmentUrl(value){
 if(!str(value,8000)||!value.trim()||/[\x00-\x20\x7f\\]/.test(value))fail('链接附件需要有效的 HTTP(S) 地址');
 if(!/^https?:\/\/[^/?#]+/i.test(value))fail('链接附件仅支持完整的 HTTP(S) 地址，不支持本地文件路径');
 let parsed;try{parsed=new URL(value)}catch{fail('链接附件地址无效')}
 if(!['https:','http:'].includes(parsed.protocol)||!parsed.hostname||parsed.username||parsed.password||/^https?:\/\/[^/?#]*@/i.test(value))fail('链接附件地址不能包含账号或密码');
 return parsed.href;
}
function linkedAttachment(a){
 if(!str(a.name,200)||!a.name.trim()||!instant(a.createdAt)||Object.keys(a).some(k=>!['id','kind','url','name','createdAt'].includes(k)))fail('链接附件元数据无效');
 normalizeLinkedAttachmentUrl(a.url);
}
/** @param {{id?: string, url: string, name: string, createdAt?: string}} input */
export function createLinkedAttachment(input={}){
 if(!record(input))fail('链接附件参数无效');
 const {id=crypto.randomUUID(),url,name,createdAt=new Date().toISOString()}=input;
 const attachment={id,kind:'link',url:normalizeLinkedAttachmentUrl(url),name:typeof name==='string'?name.trim():name,createdAt};
 identities([attachment]);linkedAttachment(attachment);return attachment;
}
function textFields(x,fields,max=3000){for(const key of fields)if(x[key]!==undefined&&!str(x[key],max))fail('文本字段无效：'+key)}
function list(x,key,max=10000){if(x[key]===undefined)x[key]=[];if(!Array.isArray(x[key])||x[key].length>max)fail('列表字段无效：'+key);return x[key]}
function identities(xs){const ids=new Set();for(const x of xs){if(!record(x)||!str(x.id,200)||!x.id.trim()||ids.has(x.id))fail('无效或重复记录 ID');ids.add(x.id)}return ids}
function journalMetadata(x){textFields(x,['journal'],1000);if(x.issns!==undefined&&(!Array.isArray(x.issns)||x.issns.length>10||x.issns.some(i=>normalizeJournalIssn(i)!==i)))fail('期刊 ISSN 列表无效')}
function literatureEvidence(x){
 if(x.typePolicy!==undefined&&x.typePolicy!==''&&x.typePolicy!=='article_review')fail('文献类型策略无效');
 if(x.typeConfirmation!==undefined){const c=x.typeConfirmation;if(!record(c)||!['article','review'].includes(c.type)||c.source!=='user'||!instant(c.confirmedAt))fail('人工类型确认无效')}
 if(x.abstractSource!==undefined){const a=x.abstractSource;if(!record(a)||!['EuropePMC','PubMed'].includes(a.source)||!str(a.id,100)||!instant(a.checkedAt))fail('摘要来源无效')}
 if(x.evidence===undefined)return;
 const e=x.evidence;if(!record(e)||e.version!=='literature-evidence-v1'||!instant(e.checkedAt)||!['verified_review','research_evidence','excluded','unknown','conflict'].includes(e.status)||!Array.isArray(e.sources)||e.sources.length>2)fail('文献类型证据无效');
 if(e.reason!==undefined&&e.reason!=='invalid_doi')fail('文献证据原因无效');
 const seen=new Set();for(const source of e.sources){if(!record(source)||!['EuropePMC','PubMed'].includes(source.source)||seen.has(source.source)||!['matched','not_found','ambiguous','unavailable'].includes(source.status)||!Array.isArray(source.publicationTypes)||source.publicationTypes.length>40||source.publicationTypes.some(t=>!str(t,200)))fail('文献索引来源无效');seen.add(source.source);textFields(source,['id'],100);textFields(source,['doi'],500);textFields(source,['origin'],50);textFields(source,['journal'],500);textFields(source,['abstract'],6000);textFields(source,['url'],2000);if(!url(source.url))fail('索引来源链接无效');if(source.evidenceFamily!==undefined&&!['PubMed','EuropePMC'].includes(source.evidenceFamily))fail('索引证据族无效')}
}
function result(x){if(!record(x))fail('检索结果无效');for(const k of ['added','updated','total'])if(!count(x[k]))fail('检索计数无效');if(x.truncated!==undefined&&typeof x.truncated!=='boolean')fail('截断标记无效')}
function reviewEvidence(ai){
 if(ai.requestTemplate!==undefined){const t=ai.requestTemplate;if(!record(t)||!/^([a-f0-9]{64})$/.test(t.hash||'')||!['default','custom'].includes(t.source))fail('请求模板快照无效');validateRequestSetting({version:t.version,text:t.text});}
 if(ai.promptTemplate!==undefined){const t=ai.promptTemplate;if(!record(t)||!str(t.version,100)||!/^([a-f0-9]{64})$/.test(t.hash||'')||!['default','custom'].includes(t.source)||!str(t.text,30000))fail('解析模板快照无效');}

 if(ai.review!==undefined&&(!parseReview(JSON.stringify(ai.review))||JSON.stringify(parseReview(ai.result))!==JSON.stringify(parseReview(JSON.stringify(ai.review)))))fail('结构化解析与原始结果不匹配');
 if(ai.reviewVersion!==undefined&&ai.reviewVersion!==1)fail('解析版本无效');
 if(ai.reviewFormat!==undefined&&!['structured','plain_text'].includes(ai.reviewFormat))fail('解析格式无效');
 if(ai.attachments!==undefined){if(!Array.isArray(ai.attachments)||ai.attachments.length>4)fail('解析附件快照无效');for(const a of ai.attachments){if(!record(a)||!str(a.id,200)||!str(a.name,200)||!count(a.size)||a.size>20*1024*1024||!['pdf_text','text','image'].includes(a.mode)||!str(a.mime,100)||!str(a.extractionVersion,100)||!/^([a-f0-9]{64})$/.test(a.sha256||''))fail('解析附件快照无效');if(a.mode!=='image'&&(!count(a.textChars)||a.textChars>100000||!/^([a-f0-9]{64})$/.test(a.textSha256||'')))fail('解析文字快照无效');if(a.pages!==undefined&&(!count(a.pages)||a.pages<1||a.pages>60))fail('解析页数无效')}}
 if(ai.input!==undefined){if(!record(ai.input)||Object.keys(ai.input).some(k=>!metadataFields.includes(k)))fail('解析输入快照无效');textFields(ai.input,['title','authors','date','type','doi','url'],3000);textFields(ai.input,['abstract'],20000)}
}
export function validate(input){
 if(!record(input)||input.schemaVersion!==2)fail('需要 schemaVersion: 2 的资料库');
 let encoded;try{encoded=JSON.stringify(input)}catch{fail('资料库无法序列化')}
 if(new TextEncoder().encode(encoded).byteLength>6*1024*1024)fail('资料库超过 6 MB，请拆分资料');
 validateCanvasTextRecords(input);
 validateCanvasSourceRecords(input);
 validateCanvasShapeRecords(input);
 const s=JSON.parse(encoded);
 if(s.wechatTracking!==undefined){
  const box=s.wechatTracking;
  if(!record(box)||!Array.isArray(box.sources)||box.sources.length>30||!Array.isArray(box.entries))fail('内容源数据无效');
  identities(box.sources);identities(box.entries);
  for(const source of box.sources){
   if(!str(source.url,3000)||!source.url.startsWith('https://')||!Array.isArray(source.domains)||!Array.isArray(source.seen)||source.seen.length>500)fail('内容源配置无效');
  }
  for(const lead of box.entries){
   if(!str(lead.title,500)||!lead.title||!lead.url||!url(lead.url)||!Array.isArray(lead.domains)||!Array.isArray(lead.refs)||lead.refs.length>18||lead.refs.some(ref=>!record(ref)||!str(ref.label,500)||!ref.url||!url(ref.url)))fail('文章线索无效');
  }
 }
 validateCanvasTextRecords(s);
 validateCanvasSourceRecords(s);
 validateCanvasShapeRecords(s);
 if(s.aiRequestTemplate!==undefined)s.aiRequestTemplate=validateRequestSetting(s.aiRequestTemplate);
 if(s.aiTemplate!==undefined)s.aiTemplate=validateTemplateSetting(s.aiTemplate);
 for(const k of ['topics','edges','items','collections','subscriptions','runs'])list(s,k);
 if(s.notes!==undefined){if(!Array.isArray(s.notes)||s.notes.length>2000)fail('笔记列表无效');identities(s.notes);for(const n of s.notes){if(!str(n.body,200000)||!instant(n.createdAt)||!instant(n.updatedAt))fail('笔记内容或时间无效');for(const k of Object.keys(n))if(!['id','body','createdAt','updatedAt'].includes(k))fail('笔记字段无效：'+k)}}
 if(s.discovery===undefined)s.discovery={candidates:[]};
 if(!record(s.discovery)||!Array.isArray(s.discovery.candidates)||s.discovery.candidates.length>500||new TextEncoder().encode(JSON.stringify(s.discovery)).byteLength>2*1024*1024)fail('候选区容量或结构无效');
 identities(s.discovery.candidates);
 for(const c of s.discovery.candidates){
  journalMetadata(c);literatureEvidence(c);
  if(!str(c.title,1000)||!c.title.trim()||c.source!=='Crossref'||!instant(c.retrievedAt)||!str(c.subscriptionId,200)||!str(c.query,500))fail('候选文献来源无效');
  textFields(c,['authors'],3000);textFields(c,['date','type','doi','url'],3000);textFields(c,['abstract'],6000);if(!url(c.url))fail('候选来源链接无效');
  if(!record(c.relevance)||!Array.isArray(c.relevance.terms)||!Array.isArray(c.relevance.matchedTerms)||!record(c.screening)||!['match','review'].includes(c.screening.status)||!Array.isArray(c.screening.reasons))fail('候选筛查信息无效');
 }
 const topics=identities(s.topics),collections=identities(s.collections);
 for(const k of ['edges','items','subscriptions','runs'])identities(s[k]);
 for(const t of s.topics){if(t.project!==undefined)validateProject(t.project);if(!str(t.title,300)||!t.title.trim()||!Number.isInteger(t.level)||t.level<0||t.level>4)fail('主题名称或熟悉度无效');textFields(t,['field'],200);textFields(t,['note','question'],100000);if(t.parentId!=null&&(typeof t.parentId!=='string'||!t.parentId||t.parentId===t.id||!topics.has(t.parentId)))fail('主题层级引用无效');if(t.canvasX!=null&&(!Number.isFinite(t.canvasX)||Math.abs(t.canvasX)>1000000))fail('主题画布位置无效');if(t.canvasY!=null&&(!Number.isFinite(t.canvasY)||Math.abs(t.canvasY)>1000000))fail('主题画布位置无效');if(t.canvasColor!=null&&!['','#f7e8a4','#cfe8ff','#d9f2d9','#f6d5e8','#e5dcff'].includes(t.canvasColor))fail('主题颜色无效');if(t.canvasW!=null&&(!Number.isFinite(t.canvasW)||t.canvasW<(isCanvasShape(t)?40:180)||t.canvasW>(isCanvasShape(t)?8000:640)))fail('主题宽度无效');if(t.canvasKind!=null&&!['topic','note','canvas','drawing','link','file'].includes(t.canvasKind))fail('卡片类型无效')}
 // References stay valid when a note is deleted: callers render a broken link,
 // never recreate the note or block unrelated workspace writes.
 for(const t of s.topics)if(t.canvasNoteId!==undefined&&(!str(t.canvasNoteId,200)||!t.canvasNoteId.trim()||t.canvasSourceKind!==undefined))fail('画布笔记引用无效');
 for(const t of s.topics){const seen=new Set([t.id]);let parent=t.parentId;while(parent){if(seen.has(parent))fail('主题层级存在循环');seen.add(parent);parent=s.topics.find(x=>x.id===parent)?.parentId}}
 if(s.canvasGroups!=null){if(!Array.isArray(s.canvasGroups))fail('画布分组无效');for(const g of s.canvasGroups){if(!record(g)||!str(g.id,200)||!g.id||!str(g.title,300)||!g.title.trim())fail('画布分组无效');if(g.parentId!=null&&(typeof g.parentId!=='string'||(g.parentId&&!topics.has(g.parentId))))fail('画布分组引用无效');if(!Number.isFinite(g.x)||!Number.isFinite(g.y)||!Number.isFinite(g.w)||!Number.isFinite(g.h)||g.w<120||g.h<100||g.w>8000||g.h>8000)fail('画布分组位置无效');if(g.color!=null&&!['','#f7e8a4','#cfe8ff','#d9f2d9','#f6d5e8','#e5dcff'].includes(g.color))fail('画布分组颜色无效')}}
 validateCanvasMembership(s);
 for(const e of s.edges){
  if(!topics.has(e.from)||!topics.has(e.to)||e.from===e.to||(e.canvasSourceKind!=='json-canvas-edge'&&!relations.has(e.relation)))fail('关系记录或主题引用无效');
  textFields(e,['label'],80);textFields(e,['note'],4000);
 }
 for(const c of s.collections){if(!str(c.name,200)||!c.name.trim())fail('分类名称无效');textFields(c,['description'],100000)}
 validateCollectionHierarchy(s.collections);
 for(const i of s.items){
  journalMetadata(i);
  if(!str(i.title,1000)||!i.title.trim())fail('条目标题无效');
  textFields(i,['authors','date','type','doi','url','version']);textFields(i,['abstract','note'],100000);
  if(!url(i.url))fail('来源链接仅支持 HTTP(S)');
  if(i.deletedAt!==undefined&&!instant(i.deletedAt))fail('回收站时间无效');
  for(const k of ['tags','collectionIds','links','versions','attachments'])list(i,k);
  if(i.tags.some(t=>!str(t,200))||i.collectionIds.some(c=>!collections.has(c)))fail('标签或分类引用无效');
  for(const l of i.links)if(!record(l)||!topics.has(l.topic)||!relations.has(l.relation))fail('条目关联主题无效');
  for(const v of i.versions){if(!record(v)||!instant(v.capturedAt)||!record(v.metadata))fail('元数据版本无效');textFields(v.metadata,['title','authors','date','type','doi','url']);textFields(v.metadata,['abstract'],100000);if(!url(v.metadata.url))fail('历史来源链接无效')}
  if(i.metadataOverrides!==undefined&&(!Array.isArray(i.metadataOverrides)||i.metadataOverrides.some(k=>!metadataFields.includes(k))))fail('人工元数据字段无效');
  if(i.aiHistory!==undefined){if(!Array.isArray(i.aiHistory)||i.aiHistory.length>20)fail('AI 历史无效');for(const h of i.aiHistory){if(!record(h)||!instant(h.capturedAt)||!record(h.metadata)||!record(h.ai)||!str(h.ai.status,100))fail('AI 历史无效');textFields(h.metadata,metadataFields,100000);textFields(h.ai,['reason','summary','analysis','result','model','inputFingerprint'],100000);reviewEvidence(h.ai)}}
  identities(i.attachments);
  for(const a of i.attachments){
   if(a.kind==='link'){linkedAttachment(a);continue}
   if(!str(a.name,200)||!a.name||!count(a.size)||a.size===0||a.size>20*1024*1024||!str(a.mime,200)||!instant(a.createdAt))fail('附件元数据无效');
  }
  if(i.ai!==undefined){if(!record(i.ai)||!str(i.ai.status,100)||!i.ai.status)fail('AI 状态无效');textFields(i.ai,['reason','summary','analysis','result','model','inputFingerprint'],100000);reviewEvidence(i.ai)}
  if(i.provenance!==undefined){if(!record(i.provenance)||!str(i.provenance.source,200))fail('来源记录无效');literatureEvidence(i.provenance);if(i.provenance.retrievedAt!==undefined&&!instant(i.provenance.retrievedAt))fail('来源时间无效');textFields(i.provenance,['subscriptionId'],200);if(i.provenance.metadata!==undefined){if(!record(i.provenance.metadata))fail('来源元数据无效');textFields(i.provenance.metadata,metadataFields,100000);journalMetadata(i.provenance.metadata)}}
 }
 for(const sub of s.subscriptions){
  if(!str(sub.name,200)||!sub.name.trim()||!str(sub.query,500)||(!sub.query.trim()&&!sub.journalIssn)||!day(sub.fromDate)||!['daily','weekly'].includes(sub.cadence)||typeof sub.enabled!=='boolean')fail('订阅配置无效');
  const normalizedIssn=normalizeJournalIssn(sub.journalIssn);if(normalizedIssn)sub.journalIssn=normalizedIssn;else delete sub.journalIssn;
  if(sub.untilDate!==undefined&&sub.untilDate!==''&&(!day(sub.untilDate)||sub.untilDate<sub.fromDate))fail('截止日期无效');if(!sub.untilDate)delete sub.untilDate;
  if(sub.typePolicy!==undefined&&sub.typePolicy!==''&&sub.typePolicy!=='article_review')fail('文献类型策略无效');if(!sub.typePolicy)delete sub.typePolicy;
  if(sub.enabled)fail('后台调度尚未接通，订阅暂只能保存为未启用');
  for(const k of ['lastAttempt','lastSuccess','lastRun'])if(sub[k]!==undefined&&sub[k]!==null&&sub[k]!==''&&!instant(sub[k]))fail('订阅检索时间无效');
  if(sub.lastResult!==undefined&&sub.lastResult!==null)result(sub.lastResult);
 }
 for(const r of s.runs){if(!str(r.subscriptionId,200)||!r.subscriptionId||!['success','partial','error'].includes(r.status)||!instant(r.at))fail('检索运行记录无效');textFields(r,['message'],1000);for(const k of ['added','updated','total'])if(r[k]!==undefined&&!count(r[k]))fail('检索运行计数无效')}
 return s;
}
export function mergeCrossref(state,works,subscriptionId,now){
 let added=0,updated=0;
 const map=new Map(state.items.filter(i=>i.doi).map(i=>[doi(i.doi),i]));
 for(const w of works){
  const d=doi(w.DOI);if(!d||!w.title?.[0])continue;
  const metadata={title:String(w.title[0]).trim().slice(0,1000),authors:(w.author||[]).map(a=>[a.given,a.family].filter(Boolean).join(' ')).join('; ').slice(0,3000),date:(w.published?.['date-parts']?.[0]||[]).map((n,i)=>i?String(n).padStart(2,'0'):String(n)).join('-'),type:w.type==='posted-content'?'预印本／发布稿（同行评审状态待核实）':w.type||'',doi:d,url:'https://doi.org/'+d,abstract:String(w.abstract||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,100000)};
  if(!metadata.title)continue;
  const existing=map.get(d);
  if(existing){
   const baseline=existing.provenance?.metadata;
   const next={...existing};
   const overrides=new Set(existing.metadataOverrides||[]);
   for(const k of metadataFields)if(existing[k]&&(baseline?.[k]===undefined||existing[k]!==baseline[k]))overrides.add(k);
   next.metadataOverrides=[...overrides];
   for(const k of metadataFields){
    if(!metadata[k]||overrides.has(k))continue;
    if(existing[k]&&(baseline?.[k]===undefined||existing[k]!==baseline[k]))continue;
    next[k]=metadata[k];
   }
   const changed=metadataFields.some(k=>(existing[k]||'')!==(next[k]||''));
   if(changed){
    next.versions=[{capturedAt:now,metadata:metadataSnapshot(existing)},...(existing.versions||[])].slice(0,20);
    invalidateAI(existing,next,now);
    updated++;
   }
   next.provenance={...existing.provenance,source:'Crossref',retrievedAt:now,subscriptionId,metadata:{...baseline,...Object.fromEntries(Object.entries(metadata).filter(([,v])=>v))}};
   Object.assign(existing,next);
  }else{
   const item={id:crypto.randomUUID(),...metadata,note:'',tags:[],collectionIds:[],links:[],version:'',versions:[],attachments:[],metadataOverrides:[],ai:{status:'not_connected'},aiHistory:[],provenance:{source:'Crossref',retrievedAt:now,subscriptionId,metadata:{...metadata}}};
   state.items.push(item);map.set(d,item);added++;
  }
 }
 return {added,updated,total:works.length};
}
