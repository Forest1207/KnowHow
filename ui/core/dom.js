export const $=s=>document.querySelector(s),uid=()=>crypto.randomUUID(),clone=o=>JSON.parse(JSON.stringify(o));
export function el(t,c,txt){const e=document.createElement(t);if(c)e.className=c;if(txt!==undefined)e.textContent=String(txt??'');return e}
export function btn(txt,fn,c='outline'){const b=el('button',c,txt);b.type='button';b.onclick=fn;return b}
export function append(p,...a){a.forEach(x=>x&&p.append(x));return p}
export function safeURL(s){try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:null}catch{return null}}
export function link(txt,url){const u=safeURL(url);if(!u)return el('span','',txt||'—');const a=el('a','',txt||url);a.href=u;a.target='_blank';a.rel='noopener noreferrer';return a}
