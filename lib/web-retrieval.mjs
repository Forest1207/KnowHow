import {requestDeadline,readResponseText,fetchWithSignal,cancelResponse} from './response-lifecycle.mjs';

export const WEB_TOOL={type:'function',function:{name:'search_web',description:'Search public web sources for current facts, recent events, fact checks, official pages, projects, releases or named emerging entities. Send only keywords about the public topic in the current user message. Do not include private text, attachment content, credentials or account details.',parameters:{type:'object',properties:{query:{type:'string',description:'Short public search terms in a useful language, including the subject and what to check'}},required:['query'],additionalProperties:false}}};

export function webIntent({question='',mode='auto'}={}){
 if(mode!=='auto')return false;
 const q=question.trim();
 if(/(?:不要|不用|无需|不必|别)(?:再)?(?:联网|上网|检索|搜索|查找|查|搜)|\b(?:without|don't|do not|no need to)\s+(?:search|browse|look)/i.test(q))return false;
 if(githubRepository(q))return true;
 if(/(?:网页|网络|网上|全网|官网|联网|官方公告|发布日志|发布页|release notes|fact.check|\bweb\b|\bonline\b)/i.test(q)&&/(?:找|查|搜|检索|verify|search|find|look|是否|核实)/i.test(q))return true;
 if(/(?:已(?:经)?|刚(?:刚)?|是否|现在|真的|最新|宣布|据说|听说).{0,18}(?:被解决|解决了|被证[明实]|证明了|发布|开源|公布|上线|下架|证实|撤回)|(?:真假|属实吗|是真的吗|核实一下)|\b(?:just|already|recently|has been)\s+(?:solved|proved|proven|released|published)|\b(?:is it true|latest release|fact.check)\b/i.test(q))return true;
 const namedModel=q.match(/^(?:请)?(?:介绍(?:一下)?|说说|了解(?:一下)?)?\s*([A-Za-z][A-Za-z0-9_-]{2,39})\s*(?:大模型|模型)(?:是什么)?[。.!！?？]*$/);
 if(namedModel&&!/^(?:RNA|DNA|AI|ML|LLM|NLP|CNN|RNN|GNN|Transformer|语言|model)$/i.test(namedModel[1]))return true;
 // A named or versioned new model/tool is a source lookup, not an evergreen explanation.
 return (/^(?:请)?(?:介绍|了解|查一下|说说|what is|tell me about)/i.test(q)||/是什[么麼]|有哪些版本|哪个版本/.test(q))
   && /\b[a-z][a-z0-9.-]{0,25}\d/i.test(q)&&/模型|软件|工具|框架|model|software|library|release/i.test(q);
}

const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',rsquo:'’',ldquo:'“',rdquo:'”'};
function decode(value){
 return String(value||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&(#x[\da-f]+|#\d+|[a-z]{2,8});/gi,(all,x)=>{
  if(x[0]!=='#')return entities[x.toLowerCase()]||all;
  const n=x[1]?.toLowerCase()==='x'?parseInt(x.slice(2),16):parseInt(x.slice(1),10);
  return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):' ';
 });
}
function plain(x,max=2000){return decode(x).replace(/<[^>]{1,1200}>/gu,' ').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/gu,' ').trim().slice(0,max)}
function canonicalLink(x){
 try{const u=new URL(decode(x).trim());if(u.protocol!=='https:'||u.username||u.password||u.port||!u.hostname.includes('.')||/^(?:\d+\.|\[)|(?:^|\.)(?:local|localhost|internal|test|invalid)$/i.test(u.hostname))return null;
 u.hash='';for(const k of [...u.searchParams.keys()])if(/^utm_|^(?:fbclid|gclid)$/i.test(k))u.searchParams.delete(k);
 return u.href.length<=1800?u.href:null}catch{return null}
}
function entry(x){const url=canonicalLink(x.url),title=plain(x.title,240);const excerpt=plain(x.excerpt,2200);if(!url||!title||!excerpt)return null;return {url,title,excerpt,source:plain(x.source,90)||new URL(url).hostname,evidenceLevel:x.evidenceLevel||'web_snippet',date:plain(x.date,90)||null}}
function tag(x,t){return new RegExp('<'+t+'(?:\\s[^>]*?)?>([\\s\\S]*?)</'+t+'>','i').exec(x)?.[1]||''}
export function parseNews(xml){
 if(!/<rss\b/i.test(xml))throw Error('invalid feed');
 const results=[];
 for(const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
  const html=m[1],title=plain(tag(html,'title'),250);
  const row=entry({url:tag(html,'link'),title,excerpt:title,source:tag(html,'source'),date:tag(html,'pubDate'),evidenceLevel:'web_headline'});
  if(row)results.push(row);if(results.length>=7)break;
 }
 return results;
}
export function webQuery(value){
 const q=String(value||'').trim();
 if(!q||q.length>240||/[\r\n]|https?:\/\/|(?:\S+@\S+\.\S+)|\b(?:sk-[a-z0-9_-]{8,}|gh[pousr]_[a-z0-9_]{8,}|AKIA[A-Z0-9]{12,}|bearer\s+\S+)|(?:API[-_ ]?key|密钥|密码)\s*[:=：]/i.test(q))return null;
 return plain(q,240)||null;
}
// Recover a short public query without forwarding conversation history, attachments,
// arbitrary URLs, multiline excerpts, or strings that do not pass webQuery.
export function publicFallbackQuery(question){
 const raw=typeof question==='string'?question.trim():'';
 const exact=raw.match(/^(?:(?:请)?(?:帮我)?(?:查一下|看一下|查找|看看|搜索)\s*)?https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})\/?[。！？?!]?$/i);
 const repo=exact&&githubRepository('GitHub '+exact[1]+'/'+exact[2]);
 if(repo)return webQuery('GitHub '+repo.join('/'));
 return webQuery(raw);
}
const RH=/黎曼猜想|riemann(?:'s)?\s+hypothesis/i;
export function directAuthorities(topic){
 if(!RH.test(topic))return [];
 return [{source:'Clay Mathematics Institute',url:'https://www.claymath.org/millennium/riemann-hypothesis/',title:'Riemann Hypothesis',scope:'clay'},
 {source:'Lean Community / Mathlib',url:'https://leanprover-community.github.io/blog/posts/riemann-hypothesis/',title:'Lean verification of the Riemann Hypothesis',scope:'lean'}];
}
export function authorityText(html,known){
 const part=/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)>/i.exec(html)?.[1]||html;
 const htmlText=part.replace(/<(script|style|header|footer|nav)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
 if(known.scope==='clay'){
  const status=plain(/<p[^>]*class=["']meta-tag["'][^>]*>([^<]+)<\/p>/i.exec(html)?.[1],70);
  const description=plain(/<div[^>]*class=["']?text-area["']?[^>]*>([\s\S]{20,6000})/i.exec(htmlText)?.[1]||htmlText,1740);
  return status&&/^(?:active|unsolved|solved|awarded|under review)$/i.test(status)?'Problem status shown on this page: '+status+'. '+description:'';
 }
 const match=htmlText.search(/on november\s+20|hereby certify|Levent Alp(?:ö|&ouml;|o)ge/i);
 return plain(match>=0?htmlText.slice(Math.max(0,match-45)):htmlText,2200);
}
async function fetchWeb(fetcher,url,headers={},limit=500000){
 const d=requestDeadline(7000);
 try{const r=await fetchWithSignal(fetcher,url,{redirect:'manual',signal:d.signal,headers:{'User-Agent':'KnowHow/1.0 (research assistant; source attribution)',...headers}});
  if(!r.ok){cancelResponse(r);throw Error('source unavailable')}
  return await readResponseText(r,{maxBytes:limit,signal:d.signal});
 }finally{d.dispose()}
}
function githubRepository(value) {
 const explicit = /github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})(?=$|[\s/#?，。；、！？)\]])/i.exec(value);
 const qualified = /github|仓库|repository/i.test(value) && /(?:^|[\s:：])([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})(?=$|[\s/#?，。；、！？)\]])/i.exec(value);
 const parts = explicit || qualified;
 if(!parts) return null;
 const name=parts[2].replace(/\.git$/i,'');
 return name && !/^\.+$/.test(name) ? [parts[1], name] : null;
}
function resultList(raw, path) {
 const data=JSON.parse(raw);
 if(path[0]==='web'&&data.type==='search'&&data.web==null)return [];
 const list=path.reduce((value,key)=>value?.[key],data);
 if(!Array.isArray(list)) throw Error('invalid source response');
 return list;
}
export async function runWebRetrieval(env,query,{fetcher=fetch,question='',additionalQueries=[]}={}){
 const first=webQuery(query);if(!first)throw Object.assign(Error('只用公开主题关键词搜索，不发送私密内容'),{status:400});
 const jobs=[];
 const enqueue=(source,promise)=>jobs.push(promise.then(rows=>({source,rows,status:rows.length?'ok':'empty'}),()=>({source,rows:[],status:'error'})));
 const queryKeys=new Set(),queries=[first,...(Array.isArray(additionalQueries)?additionalQueries.slice(0,2):[])].map(webQuery).filter(q=>{
  if(!q)return false;const key=q.normalize('NFKC').toLowerCase();if(queryKeys.has(key))return false;queryKeys.add(key);return true;
 });
 const topic=question+' '+queries.join(' ');
 const repo=githubRepository(question)||queries.map(githubRepository).find(Boolean);
 if(repo){
  const target=repo.map(encodeURIComponent).join('/');
  enqueue('GitHub',fetchWeb(fetcher,'https://api.github.com/repos/'+target,{Accept:'application/vnd.github+json'})
   .then(raw=>{
    const item=JSON.parse(raw);
    if(typeof item.full_name!=='string'||item.full_name.toLowerCase()!==repo.join('/').toLowerCase())throw Error('unexpected repository');
    return [entry({title:item.full_name,url:item.html_url,excerpt:item.description||item.full_name,source:'GitHub 仓库',evidenceLevel:'web_metadata'})].filter(Boolean);
   }));
 }

 for(const a of directAuthorities(topic)){
  enqueue(a.source,fetchWeb(fetcher,a.url,{Accept:'text/html'}).then(body=>[entry({...a,excerpt:authorityText(body,a),evidenceLevel:'web_page'})].filter(Boolean)));
 }
 for(const q of queries){
 // No paid signup or implicit credentials: use authenticated general-web index when available.
 if(typeof env.BRAVE_SEARCH_API_KEY==='string'&&env.BRAVE_SEARCH_API_KEY.length>10){
  const u=new URL('https://api.search.brave.com/res/v1/web/search');u.search=new URLSearchParams({q,count:'8'});
  enqueue('Brave Search',fetchWeb(fetcher,u,{Accept:'application/json','X-Subscription-Token':env.BRAVE_SEARCH_API_KEY})
   .then(raw=>resultList(raw,['web','results']).slice(0,8).map(({title,url,description,page_age})=>entry({title,url,excerpt:description,date:page_age})).filter(Boolean)));
 }
 // Public first-party APIs/feeds, not consumer search result scraping.
 const cn=/[\u3400-\u9fff]/u.test(q), wiki=cn?'zh':'en';
 const news=new URL('https://news.google.com/rss/search');
 news.search=new URLSearchParams({q,hl:cn?'zh-CN':'en-US',gl:cn?'HK':'US',ceid:cn?'HK:zh-Hant':'US:en'});
 enqueue('Google 新闻索引',fetchWeb(fetcher,news,{Accept:'application/rss+xml'}).then(parseNews));
 if(!repo&&/github|开源|代码|仓库|repo|release/i.test(q)&&!RH.test(topic)){
  const u=new URL('https://api.github.com/search/repositories');u.search=new URLSearchParams({q:q.replace(/\bgithub\b|开源|代码|仓库|\brepo\b/gi,' ').trim()||q,per_page:'5'});
  enqueue('GitHub',fetchWeb(fetcher,u,{Accept:'application/vnd.github+json'}).then(raw=>resultList(raw,['items']).map(r=>entry({title:r.full_name,url:r.html_url,excerpt:r.description||'Public GitHub repository: '+r.full_name,source:'GitHub 仓库',evidenceLevel:'web_metadata'})).filter(Boolean)));
 }else if(!repo&&!RH.test(topic)){
  const u=new URL('https://'+wiki+'.wikipedia.org/w/api.php');u.search=new URLSearchParams({action:'query',list:'search',srsearch:q,srlimit:'3',format:'json'});
  enqueue('Wikipedia',fetchWeb(fetcher,u,{Accept:'application/json'}).then(raw=>resultList(raw,['query','search']).map(x=>entry({title:x.title,url:'https://'+wiki+'.wikipedia.org/?curid='+x.pageid,excerpt:x.snippet,source:'Wikipedia'})).filter(Boolean)));
 }
 }
 const outcomes=await Promise.all(jobs), seen=new Set(), rows=[], stats=new Map();
 for(const group of outcomes){
  const combined=stats.get(group.source)||{source:group.source,states:new Set(),urls:new Set()};
  combined.states.add(group.status);for(const row of group.rows)combined.urls.add(row.url);stats.set(group.source,combined);
 }
 // Round-robin after the direct authorities so an early query cannot crowd out the others.
 for(let i=0;i<8&&rows.length<10;i++)for(const group of outcomes){
  const row=group.rows[i];if(row&&!seen.has(row.url)&&rows.length<10){seen.add(row.url);rows.push(row)}
 }
 const sources=[...stats.values()].map(({source,states,urls})=>({source,status:states.has('ok')?(states.has('error')?'partial':'ok'):states.has('error')?'error':'empty',count:urls.size}));
 return {rows,sources,coverage:env.BRAVE_SEARCH_API_KEY?'general_index':'public_news_and_source_indexes'};
}
