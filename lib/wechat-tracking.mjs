import {fetchWechatFeed} from './wechat-feed.mjs';
export function tracking(state){
 if(!state.wechatTracking)state.wechatTracking={sources:(state.autoBulletin?.feeds||[]).filter(f=>f.url).map(f=>({id:crypto.randomUUID(),url:f.url,name:f.name||'',domains:[],seen:[],failures:0})),entries:[]};
 return state.wechatTracking;
}
export function articleKey(raw){
 try{
  const u=new URL(raw);
  if(u.hostname==='mp.weixin.qq.com'&&u.searchParams.has('__biz')&&u.searchParams.has('mid'))return [u.hostname,u.searchParams.get('__biz'),u.searchParams.get('mid'),u.searchParams.get('idx')||'1'].join('/');
  u.hash='';for(const k of [...u.searchParams.keys()])if(/^utm_|^(?:scene|from|isappinstalled|clicktime)$/i.test(k))u.searchParams.delete(k);
  u.searchParams.sort();return u.href;
 }catch{return ''}
}
function references(text){
 const refs=new Map();
 const add=(label,url)=>{if(refs.size<18)refs.set(url,{label,url})};
 for(const m of text.matchAll(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi)){const doi=m[0].replace(/[.;)]+$/,'');add(doi,'https://doi.org/'+doi)}
 for(const m of text.matchAll(/\b(PMID\s*[:：]?\s*(\d+)|PMC(\d+)|arXiv\s*:\s*(\d{4}\.\d{4,5}))/gi))add(m[0],m[2]?'https://pubmed.ncbi.nlm.nih.gov/'+m[2]+'/':m[3]?'https://pmc.ncbi.nlm.nih.gov/articles/PMC'+m[3]+'/':'https://arxiv.org/abs/'+m[4]);
 for(const m of text.matchAll(/\[([^\]\n]{1,180})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)<>\]]+)/g)){
  try{const u=new URL(m[2]||m[3]);if(!/^(https?):$/.test(u.protocol)||/weixin\.qq\.com$|qpic\.cn$/.test(u.hostname)||/\.(png|jpg|gif)$/i.test(u.pathname))continue;
  add(m[1]||u.hostname,u.href)}catch{}
 }
 return [...refs.values()];
}
const normalized=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
export async function addLead(state,source,article){
 const {entries}=tracking(state),key=articleKey(article.url);
 if(!/^https?:\/\//i.test(key)&&!key.startsWith('mp.weixin.qq.com/'))return false;
 if(!key||entries.some(e=>articleKey(e.url)===key))return false;
 const body=article.content||'',text=[article.title,body||article.summary].join('\n'),refs=references(text);
 const digest=body.length>120?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized(body))))).map(n=>n.toString(16).padStart(2,'0')).join(''):'';
 const related=entries.find(e=>(digest&&e.digest===digest)||normalized(e.title)===normalized(article.title));
 const scholarly=refs.some(r=>/https:\/\/(?:doi\.org|pubmed\.ncbi|pmc\.ncbi|arxiv\.org)\//.test(r.url)||/https:\/\/(?:pubmed|pmc)\.ncbi\.nlm\.nih\.gov\//.test(r.url));
 const kind=/推广|优惠|限时购买/.test(text)?'产品宣传':/报名|会议通知/.test(article.title)?'活动通知':/教程|入门指南/.test(article.title)?'方法教程':/观点|评论/.test(article.title)?'观点评论':scholarly?'研究解读':'未分类';
 const terms=(source.interest||'').split(/[\s，,、；;]+/).filter(Boolean);
 if(!terms.length)for(const t of state.topics||[])if(source.domains?.includes(t.id))terms.push(...(t.title.match(/[A-Za-z][A-Za-z0-9-]+|[\u3400-\u9fff]{2,}/g)||[]));
 const matched=terms.filter(t=>text.toLowerCase().includes(t.toLowerCase()));
 const update=scholarly||refs.some(r=>/github\.com\//.test(r.url)&&/发布|更新|release/i.test(text));
 const important=!related&&update&&!['产品宣传','观点评论','活动通知'].includes(kind)&&(!terms.length||matched.length>0);
 entries.unshift({id:crypto.randomUUID(),sourceId:source.id,title:String(article.title).slice(0,500),account:article.account||source.name,date:article.date||'',url:article.url,summary:(article.summary||'').slice(0,500),refs,digest,kind,important,
  status:related?'疑似转载':state.items.some(i=>articleKey(i.url)===key)?'已保存':important?'重要更新':matched.length?'可能相关':'待读',duplicateOf:related?.id||'',domains:[...(source.domains||[])],reason:related?'与已有文章标题或正文一致':matched.length?'命中关注词：'+matched.join('、'):scholarly?'包含可追溯的论文标识':'等待核对原始来源',createdAt:new Date().toISOString()});
 return true;
}
export async function syncSource(state,source,options={}){
 const now=new Date().toISOString();source.lastAttempt=now;
 try{
  const feed=await fetchWechatFeed(source.url,{...options,etag:source.etag,lastModified:source.lastModified});
  let added=0;source.seen||=[];
  if(!feed.unchanged){
   if(source.detectedName&&source.detectedName!==feed.feedTitle)throw Error('来源名称发生变化：'+feed.feedTitle);
   source.name=source.detectedName=feed.feedTitle;source.format=feed.format;
   for(const article of feed.items.slice().reverse()){
    const guid=article.guid||articleKey(article.url);if(source.seen.includes(guid))continue;
    if(await addLead(state,source,article))added++;
    source.seen.push(guid);
   }
   source.seen=source.seen.slice(-500);source.etag=feed.etag;source.lastModified=feed.lastModified;
   source.titleOnly=feed.items.length>0&&feed.items.every(e=>!e.content);
  }
  source.lastSuccess=now;source.failures=0;source.lastAdded=added;source.status=added?(source.titleOnly?'仅有标题':'正常'):'没有新文章';
 }catch(e){source.failures=(source.failures||0)+1;source.status=String(e.message||'来源不可访问').slice(0,250)}
}
