import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {readCompactCss} from './scripts/compact-css.mjs';
test('member-only frame CSP preserves public/login protection and existing security directives',async()=>{
 const source=(await readFile('app/route.ts','utf8')).replace(/^import .*\n/gm,'').replace(/export /g,'');
 for(const member of [true,false]){
  const GET=new Function('homeHtml','html','loginHtml','resolveMember','env',stripTypeScriptTypes(source)+';return GET')('home','workspace','login',async()=>member?{id:'synthetic'}:null,{});
  for(const suffix of ['','?workspace']){const r=await GET(new Request('https://atlas.example/'+suffix)),csp=r.headers.get('content-security-policy');assert.ok(csp.includes(member?'frame-src https:':"frame-src 'none'"));for(const directive of ["script-src 'self'","connect-src 'self'","object-src 'none'","base-uri 'none'","form-action 'self'","frame-ancestors 'self' https://chatgpt.com"])assert.ok(csp.includes(directive),directive);assert.equal(r.headers.get('referrer-policy'),'no-referrer');assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(await r.text(),member?'workspace':suffix?'login':'home')}
 }
});
test('reader grants no same-origin, popup, top-navigation or arbitrary permission escape',async()=>{
 const src=await readFile('ui/app.js','utf8'),part=src.slice(src.indexOf('const WEB_HISTORY_LIMIT'),src.indexOf('// The bulletin'));
 assert.match(part,/setAttribute\('sandbox','allow-scripts allow-forms'\)/);assert.doesNotMatch(part,/allow-same-origin|allow-top-navigation|allow-popups|allow-downloads|allow-storage-access|srcdoc|postMessage|contentWindow|contentDocument|setSandbox|sandboxEnabled/);
 assert.match(part,/setAttribute\('referrerpolicy','no-referrer'\)/);assert.match(src,/function expireSession\(\)\{clearWebReader\(\)/);assert.match(src,/addEventListener\?\.\('pagehide',\(\)=>\{clearAccountLinkPasswords\(\);clearWebReader\(\)/);
});

test('browser has its own mode separate from reading',async()=>{const css=readCompactCss('ui/style.css');assert.doesNotMatch(css,/body:not\(\[data-mode=organize\]\) #nav/);assert.match(css,/body\[data-mode=discover\] #nav\{display:none\}/);const app=await readFile('ui/app.js','utf8');assert.match(app,/read:\{label:'阅读',views:\['bulletin'\]\},web:\{label:'浏览器',views:\['web'\]\}/)});
