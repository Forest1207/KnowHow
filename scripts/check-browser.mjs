import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {emptyState} from '../lib/pkm.mjs';
const {chromium}=await import(process.env.KNOWHOW_PLAYWRIGHT_MODULE||'playwright-core');
const output=resolve(process.env.KNOWHOW_BROWSER_OUTPUT||'/tmp/knowhow-browser-check');await mkdir(output,{recursive:true});
const html=JSON.parse((await readFile('lib/ui.ts','utf8')).match(/^export const html = (.*);\s*$/s)[1]);
const state=emptyState();state.items=[{id:'fixture-paper',title:'测试文献：研究方法与证据',type:'journal-article',authors:'Test Author',date:'2026',doi:'',url:'',abstract:'用于组件验收的本地测试摘要。',note:'',tags:['研究方法'],collectionIds:[],links:[],attachments:[],versions:[],provenance:{source:'manual'},ai:{status:'not_connected'}}];state.notes=[{id:'fixture-note',body:'# 测试笔记\n\n保存的正文与引用核对。',createdAt:'2026-01-01',updatedAt:'2026-01-01'}];state.autoBulletin={enabled:false};
const publicRoot=resolve('public'),mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{const path=new URL(req.url,'http://local').pathname;
  if(path.startsWith('/api/')){let data={};if(path==='/api/session')data={user:{id:'fixture-user',displayName:'测试用户',email:'test@example.test',role:'member'}};else if(path==='/api/state')data={state,revision:1,capabilities:{}};else if(path.startsWith('/api/providers'))data={providers:[],secureStorage:true};else if(path.startsWith('/api/research/conversations'))data={conversations:[]};else if(path.startsWith('/api/projects'))data={projects:[]};else if(path.startsWith('/api/canvases'))data={canvases:[]};res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(data));return}
  if(path==='/app'||path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end(html);return}
  const file=resolve(publicRoot,'.'+decodeURIComponent(path));if(!file.startsWith(publicRoot+sep))throw Error('path');const content=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(content);
 }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
let browser;const report=[];
try{
 browser=await chromium.launch({executablePath:process.env.KNOWHOW_CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 for(const [name,viewport] of [['desktop',{width:1365,height:900}],['mobile',{width:390,height:844}]]){
  const context=await browser.newContext({viewport}),page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.goto(origin+'/app');await page.locator('#cloudBadge').filter({hasText:'已连接'}).waitFor({state:'attached'});await page.locator('.library-toolbar').waitFor();
  assert.equal(requests.some(url=>/\/runtime-[^/]+\.js/.test(url)),false,'note runtime must not load with the library');
  await page.locator('#libraryRow-0').click();await page.locator('#libraryField-title').waitFor();assert.equal(await page.locator('#libraryField-title').inputValue(),state.items[0].title);
  console.log('Checking '+name);
  for(const route of ['library','notes','topics','subscriptions','bulletin','journals','wechat','web','map']){
   await page.evaluate(route=>{location.hash='#'+route},route);
   await page.waitForFunction(route=>document.body.dataset.view===route,route);
   await page.locator('#content > *').first().waitFor();await page.locator('.feature-loading').waitFor({state:'detached'});
   if(route==='notes'){
    await page.locator('#notePage h1').waitFor();assert.equal(await page.locator('#notePage h1').textContent(),'测试笔记');
    await page.getByRole('button',{name:'源代码模式',exact:true}).click();await page.locator('.note-source').waitFor();assert.equal(await page.locator('.note-source').inputValue(),state.notes[0].body);
    await page.getByRole('button',{name:'返回实时预览',exact:true}).click();await page.locator('#notePage h1').waitFor();
    if(name==='mobile'){await page.locator('#menuToggle').click({timeout:5000});await page.waitForFunction(()=>document.body.classList.contains('sidebar-open'));await page.locator('#closeSidebar').click();assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false');await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=1&&document.querySelector('.rail').getBoundingClientRect().right<=1)}
   }
   if(route==='map')await page.locator('.wb-boot').waitFor({state:'detached',timeout:30000});
   assert.equal(await page.locator('#content').getByText('页面暂时无法加载',{exact:true}).count(),0,route);
   const dimensions=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
   assert.ok(dimensions.document<=dimensions.viewport+2,name+' '+route+' horizontal overflow');
   report.push({viewport:name,route,...dimensions});console.log(name+' '+route+' '+JSON.stringify(dimensions));
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:resolve(output,name+'-'+route+'.png')});
  }
  assert.deepEqual(errors,[],name+' browser errors');await context.close();
 }
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({screenshots:output,checks:report.length,overflow:report.filter(row=>row.document>row.viewport+2)},null,2));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
