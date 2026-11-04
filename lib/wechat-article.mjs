// Single public WeChat article importer. No login state, cookies, or history.
const MAX_HTML = 6 * 1024 * 1024;
const MAX_CONTENT = 100000;
const decode = value => String(value ?? '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, code) => {
 if (code[0] !== '#') return ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '})[code.toLowerCase()];
 const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
 return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
});
const textOf = value => decode(String(value ?? '').replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function extractDiv(html, id) {
 const match = new RegExp('<div\\b[^>]*\\bid="' + id + '"[^>]*>', 'i').exec(html);
 if (!match) return '';
 const start = match.index + match[0].length;
 let depth = 1;
 const tag = /<div\b|<\/div>/gi;
 tag.lastIndex = start;
 let token;
 while ((token = tag.exec(html))) {
  depth += token[0].toLowerCase().startsWith('</') ? -1 : 1;
  if (depth === 0) return html.slice(start, token.index);
 }
 return '';
}

function cleanContent(fragment) {
 return fragment
  .replace(/<script\b[\s\S]*?<\/script>/gi, '')
  .replace(/<style\b[\s\S]*?<\/style>/gi, '')
  .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\s+on[a-z]+\s*=\s*"[^"]*"/gi, '')
  .replace(/\s+on[a-z]+\s*=\s*'[^']*'/gi, '')
  .replace(/data-src=(["'])(.*?)\1/gi, 'src=$1$2$1')
  .trim();
}

function toMarkdown(fragment) {
 let value = fragment;
 value = value.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, (all, inner) => '\n# ' + textOf(inner) + '\n');
 value = value.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, (all, inner) => '\n## ' + textOf(inner) + '\n');
 value = value.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, (all, inner) => '\n### ' + textOf(inner) + '\n');
 value = value.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (all, inner) => '\n- ' + textOf(inner));
 value = value.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (all, inner) => '\n> ' + textOf(inner) + '\n');
 value = value.replace(/<br\s*\/?>/gi, '\n');
 value = value.replace(/<\/p\s*>/gi, '\n\n');
 value = value.replace(/<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>/gi, (all, src) => '\n![](' + decode(src) + ')\n');
 value = value.replace(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (all, href, inner) => '[' + textOf(inner) + '](' + decode(href) + ')');
 value = decode(value.replace(/<[^>]+>/g, ''));
 return value.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_CONTENT);
}

async function fetchArticle(url, {fetchImpl = fetch, timeoutMs = 15000} = {}) {
 let parsed;
 try { parsed = new URL(String(url || '')); } catch { throw Object.assign(new Error('公众号链接无效'), {status: 400}); }
 if (parsed.protocol !== 'https:' || parsed.hostname !== 'mp.weixin.qq.com' || !/^\/s(?:\/|$)/.test(parsed.pathname)) throw Object.assign(new Error('只支持 mp.weixin.qq.com 的公开文章链接'), {status: 400});
 let response;
 try { response = await fetchImpl(parsed, {signal: AbortSignal.timeout(timeoutMs), headers: {Accept: 'text/html,application/xhtml+xml', Referer: 'https://mp.weixin.qq.com/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36'}}); }
 catch { throw Object.assign(new Error('无法读取公众号文章'), {status: 502}); }
 if (!response.ok) throw Object.assign(new Error('公众号文章暂不可用（HTTP ' + response.status + '）'), {status: 502});
 const finalUrl = new URL(response.url || parsed.href);
 if (finalUrl.hostname !== 'mp.weixin.qq.com') throw Object.assign(new Error('公众号链接跳转到了非微信页面'), {status: 502});
 let html;
 try { html = await response.text(); } catch { throw Object.assign(new Error('公众号文章无法读取'), {status: 502}); }
 if (!html || html.length > MAX_HTML) throw Object.assign(new Error('公众号文章过大或为空'), {status: 502});
 return {html, url: finalUrl.href};
}

export function wechatSummary(markdown) {
 return String(markdown || '')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/[*_~`>]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 300);
}

export async function importWechatArticle(url, options = {}) {
 const {html,url: finalUrl} = await fetchArticle(url, options);
 const titleMatch = /<[^>]*id="activity-name"[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i.exec(html);
 const accountMatch = /<[^>]*id="js_name"[^>]*>([\s\S]*?)<\/a>/i.exec(html) || /var\s+nickname\s*=\s*["']([^"']+)["']/i.exec(html);
 const dateMatch = /var\s+ct\s*=\s*["'](\d+)["']/i.exec(html);
 const rawContent = extractDiv(html, 'js_content');
 if (!rawContent) throw Object.assign(new Error('未找到公众号正文，可能被风控或文章已删除'), {status: 422});
 const content = toMarkdown(cleanContent(rawContent));
 if (!content) throw Object.assign(new Error('公众号正文为空'), {status: 422});
 const title = textOf(titleMatch?.[1] || '');
 const account = textOf(accountMatch?.[1] || '');
 const date = dateMatch ? new Date(Number(dateMatch[1]) * 1000).toISOString().slice(0, 10) : '';
 return {url: finalUrl, title: title || '未命名公众号文章', account, date, content, summary: wechatSummary(content), contentLength: content.length};
}
