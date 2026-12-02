// RSS/Atom subscription reader for WeChat article feeds (e.g. We-MP-RSS).
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ITEMS = 20;
const privateHost = host => {
 const h = String(host || '').toLowerCase().replace(/\.$/, '');
 if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h === '[::1]') return true;
 if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) {
  const [a, b] = h.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
 }
 return h.includes(':');
};
const checkedUrl = value => {
 let url;
 try { url = new URL(String(value || '')); } catch { throw Object.assign(new Error('订阅源地址无效'), {status: 400}); }
 if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || privateHost(url.hostname)) throw Object.assign(new Error('订阅源必须是公开的 HTTPS 地址'), {status: 400});
 return url;
};
const decode = value => String(value ?? '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, code) => {
 if (code[0] !== '#') return ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '})[code.toLowerCase()];
 const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
 return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
});
const strip = value => decode(String(value ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
const text = value => decode(String(value ?? '').replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (xml, names) => {
 for (const name of names) {
  const match = new RegExp('<' + name.replace(':', '\\:') + '\\b[^>]*>([\\s\\S]*?)<\\/' + name.replace(':', '\\:') + '>', 'i').exec(xml);
  if (match) return strip(match[1]).trim();
 }
 return '';
};
const atomLink = xml => {
 for(const [tag] of xml.matchAll(/<link\b[^>]*>/gi)){
  const rel=/\brel=["']([^"']+)["']/i.exec(tag)?.[1];
  if(rel&&rel.toLowerCase()!=='alternate')continue;
  const href=/\bhref=["']([^"']+)["']/i.exec(tag)?.[1];
  if(href)return decode(href);
 }
 return '';
};
const attrLink = xml => {
 const match = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(xml);
 return match ? text(match[1]) : '';
};
function markdown(value) {
 let body = String(value || '').replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
 body = body.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (all, inner) => '\n# ' + text(inner) + '\n');
 body = body.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (all, inner) => '\n## ' + text(inner) + '\n');
 body = body.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (all, inner) => '\n### ' + text(inner) + '\n');
 body = body.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (all, inner) => '\n- ' + text(inner));
 body = body.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p\s*>/gi, '\n\n');
 body = body.replace(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, (all, src) => '\n![](' + decode(src) + ')\n');
 body = body.replace(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (all, href, inner) => '[' + text(inner) + '](' + decode(href) + ')');
 body = decode(body.replace(/<[^>]+>/g, ''));
 return body.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
}
function parseDate(value) {
 const textValue = text(value);
 if (!textValue) return '';
 const date = new Date(textValue);
 return Number.isNaN(date.getTime()) ? textValue.slice(0, 40) : date.toISOString().slice(0, 10);
}

export async function fetchWechatFeed(value, {fetchImpl = fetch, timeoutMs = 15000, etag, lastModified} = {}) {
 const url = checkedUrl(value);
 let response, target=url;
 const signal=AbortSignal.timeout(timeoutMs);
 for(let hop=0;hop<=4;hop++){
  try{response=await fetchImpl(target,{signal,redirect:'manual',headers:{
   ...(etag&&target.origin===url.origin?{'If-None-Match':etag}:{}),
   ...(lastModified&&target.origin===url.origin?{'If-Modified-Since':lastModified}:{}),
   Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml','User-Agent':'KnowledgeAtlas/3.0 (wechat RSS reader)'}});
  }catch{throw Error('订阅源暂时无法连接')}
  if(![301,302,303,307,308].includes(response.status))break;
  const location=response.headers.get('location');await response.body?.cancel();
  if(!location||hop===4)throw Error('订阅源重定向无效');
  target=checkedUrl(new URL(location,target).href);
 }
 if(response.status===304)return {unchanged:true,items:[]};
 if (!response.ok) throw Object.assign(new Error('订阅源返回错误（HTTP ' + response.status + '）'), {status: 502});
 const finalUrl = new URL(response.url || target.href);
 if (finalUrl.protocol !== 'https:' || privateHost(finalUrl.hostname)) throw Object.assign(new Error('订阅源跳转到了不安全地址'), {status: 400});
 let xml;
 try { xml = await response.text(); } catch { throw Object.assign(new Error('订阅源内容无法读取'), {status: 502}); }
 if (!xml || xml.length > MAX_BYTES) throw Object.assign(new Error('订阅源内容过大或为空'), {status: 502});
 const format=/<feed\b/i.test(xml)?'Atom':/<(?:rss|rdf:RDF)\b/i.test(xml)?'RSS':'';
 if(!format)throw Error('地址未返回 RSS 或 Atom');
 const channel = /<channel\b[\s\S]*?<\/channel>/i.exec(xml)?.[0] || /<feed\b[\s\S]*?<\/feed>/i.exec(xml)?.[0] || xml;
 const feedTitle = text(tag(channel, ['title'])) || finalUrl.hostname;
 const blocks = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map(match => match[0]).slice(0, MAX_ITEMS);
 const items = [];
 const seen = new Set();
 for (const block of blocks) {
  const title = text(tag(block, ['title']));
  const link = atomLink(block) || attrLink(block) || text(tag(block, ['guid']));
  if (!title || !link || seen.has(link)) continue;
  seen.add(link);
  const content = markdown(tag(block, ['content:encoded', 'content', 'description', 'summary']));
  if(!/^https?:\/\//i.test(link))continue;
  items.push({title, guid:tag(block,['guid','id']).slice(0,500),content,url:link.replace(/^http:\/\/mp\.weixin\.qq\.com\//i,'https://mp.weixin.qq.com/'), date: parseDate(tag(block, ['pubDate', 'published', 'updated'])), summary: content.replace(/\s+/g, ' ').slice(0, 500)});
 }
 return {format,etag:response.headers.get('etag')||'',lastModified:response.headers.get('last-modified')||'',feedTitle, url: finalUrl.href, count: items.length, items};
}
