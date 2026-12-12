import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {emptyState} from '../lib/pkm.mjs';
import {describeTemplate} from '../lib/ai-template.mjs';
import {describeRequestTemplate} from '../lib/ai-request-template.mjs';
const {chromium}=await import(process.env.KNOWHOW_PLAYWRIGHT_MODULE||'playwright-core');
const output=resolve(process.env.KNOWHOW_BROWSER_OUTPUT||'/tmp/knowhow-browser-check');await mkdir(output,{recursive:true});
const html=JSON.parse((await readFile('lib/ui.ts','utf8')).match(/^export const html = (.*);\s*$/s)[1]);
const state=emptyState();state.items=[{id:'fixture-paper',title:'测试文献：研究方法与证据',type:'journal-article',authors:'Test Author',date:'2026',doi:'',url:'',abstract:'用于组件验收的本地测试摘要。',note:'',tags:['研究方法'],collectionIds:[],links:[],attachments:[],versions:[],provenance:{source:'manual'},ai:{status:'not_connected'}}];state.notes=[{id:'fixture-note',body:'# 测试笔记\n\n保存的正文与引用核对。',createdAt:'2026-01-01',updatedAt:'2026-01-01'}];state.autoBulletin={enabled:false};
// A tiny, self-contained PDF exercises the actual PDF.js renderer and text index.
// Multiple paragraphs let us check that a step moves the highlight and saves only its own passage.
const stream=[
 'BT /F1 10 Tf 66 736 Td 0.20 0.32 0.50 rg (ASTROPHYSICS    /    GW150914) Tj ET',
 '0.75 G 0.6 w 66 722 m 546 722 l S',
 'BT /F1 24 Tf 66 674 Td 0.10 0.12 0.16 rg (Evidence from two observatories) Tj ET',
 'BT /F1 14 Tf 66 632 Td 22 TL (How can we tell a passing gravitational wave from a local disturbance?) Tj',
 'T* (Two distant instruments can compare the arrival times of the same signal.) Tj ET',
 'BT /F1 14 Tf 66 557 Td 22 TL (On 14 September 2015, the two LIGO observatories recorded a chirp.) Tj',
 'T* (It arrived at Livingston about 7 milliseconds before Hanford.) Tj ET',
 'BT /F1 14 Tf 66 486 Td 22 TL (As two black holes orbit more rapidly, the frequency of the waves rises.) Tj',
 'T* (The signal reaches a peak near merger and then fades.) Tj ET',
 'BT /F1 10 Tf 66 422 Td 0.20 0.32 0.50 rg (01    /    FREQUENCY OVER TIME) Tj ET',
 '0.88 G 0.5 w 66 390 m 546 390 l 66 355 m 546 355 l 66 320 m 546 320 l S',
 '0.18 0.31 0.54 RG 1.4 w 66 355 m 130 379 156 323 198 355 c 237 394 263 303 294 355 c',
 '317 407 342 290 363 355 c 383 421 401 285 418 355 c 431 426 444 273 458 355 c',
 '468 434 476 266 486 355 c 494 413 502 318 509 355 c 518 377 521 347 529 355 c 546 355 l S',
 'BT /F1 11 Tf 66 270 Td (Illustration of a chirp, not measured strain data.) Tj ET'
].join('\n');
const objects=[
 '<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R >>',
 '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
 '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
 '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
 `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
 '<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>',
 '<< /Title (Evidence) /Parent 6 0 R /Dest [3 0 R /Fit] >>'
];
let pdf='%PDF-1.4\n';const offsets=[0];
for(const [index,object] of objects.entries()){offsets.push(Buffer.byteLength(pdf));pdf+=`${index+1} 0 obj\n${object}\nendobj\n`}
const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
// A large non-linearized PDF: page two lives beyond an unused 2 MiB stream.
const rangeObjects=[...objects];rangeObjects[1]='<< /Type /Pages /Kids [3 0 R 9 0 R] /Count 2 >>';
rangeObjects.push('<< /Length 2097152 >>\nstream\n'+' '.repeat(2097152)+'\nendstream');
rangeObjects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 10 0 R >>');
const secondStream='BT /F1 18 Tf 72 720 Td (Second page loaded on demand) Tj ET';rangeObjects.push(`<< /Length ${secondStream.length} >>\nstream\n${secondStream}\nendstream`);
let rangePdf='%PDF-1.4\n';const rangeOffsets=[0];for(const [i,obj] of rangeObjects.entries()){rangeOffsets.push(Buffer.byteLength(rangePdf));rangePdf+=`${i+1} 0 obj\n${obj}\nendobj\n`}
const rangeXref=Buffer.byteLength(rangePdf);rangePdf+=`xref\n0 ${rangeOffsets.length}\n0000000000 65535 f \n`+rangeOffsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${rangeOffsets.length} /Root 1 0 R >>\nstartxref\n${rangeXref}\n%%EOF\n`;
const rangeBytes=Buffer.from(rangePdf);let transferred=0;
const publicRoot=resolve('public'),mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
const server=createServer(async(req,res)=>{
 try{const path=new URL(req.url,'http://local').pathname;
  if(path==='/api/attachments/range-pdf'||path==='/api/attachments/conversation-pdf'){
   assert.equal(req.headers['x-pkm-user'],'fixture-user');const m=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range||'');assert.ok(m,'reader must request ranges');
   if(req.headers['if-match'])assert.equal(req.headers['if-match'],'"range-v1"');
   const begin=Number(m[1]),end=Math.min(Number(m[2]),rangeBytes.length-1),chunk=rangeBytes.subarray(begin,end+1);transferred+=chunk.length;
   await new Promise(r=>setTimeout(r,100));res.writeHead(206,{'Content-Type':'application/octet-stream','Content-Range':`bytes ${begin}-${end}/${rangeBytes.length}`,'Content-Length':chunk.length,'ETag':'"range-v1"','Accept-Ranges':'bytes'});res.end(chunk);return;
  }
  if(path==='/api/attachments/fixture-pdf'){res.writeHead(200,{'Content-Type':'application/pdf'});res.end(pdf);return}
  if(path.startsWith('/api/')){let data={};if(path==='/api/session')data={user:{id:'fixture-user',displayName:'测试用户',email:'test@example.test',role:'member'}};else if(path==='/api/state')data={state,revision:1,capabilities:{}};else if(path==='/api/ai/template')data=await describeTemplate(state,1);else if(path==='/api/ai/request-template')data=await describeRequestTemplate(state,1);else if(path==='/api/account/login-methods')data={methods:[{provider:'password',email:'test@example.test'}],currentMethod:'password',email:'test@example.test',passwordAccountExists:true,chatgptSignInPath:'/signin-with-chatgpt?return_to=%2F%23link-chatgpt',chatgptCandidate:null};else if(path==='/api/discovery')data={candidates:[],revision:1};else if(path.startsWith('/api/providers'))data={providers:[],secureStorage:true};else if(path.startsWith('/api/research/conversations'))data={conversations:[]};else if(path.startsWith('/api/projects'))data={projects:[]};else if(path.startsWith('/api/canvases'))data={canvases:[]};res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(data));return}
  if(path==='/app'||path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end(html);return}
  const file=resolve(publicRoot,'.'+decodeURIComponent(path));if(!file.startsWith(publicRoot+sep))throw Error('path');const content=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'});res.end(content);
 }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
let browser;const report=[];
try{
 browser=await chromium.launch({executablePath:process.env.KNOWHOW_CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 for(const [name,viewport] of [['desktop',{width:1365,height:900}],['tablet',{width:820,height:1000}],['mobile',{width:390,height:844}]]){
  const context=await browser.newContext({viewport,reducedMotion:'reduce'}),page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));
  await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  await page.goto(origin+'/app');await page.locator('#cloudBadge').filter({hasText:'已连接'}).waitFor({state:'attached'});await page.locator('.library-toolbar').waitFor();
  assert.equal(requests.some(url=>/\/runtime-[^/]+\.js/.test(url)),false,'note runtime must not load with the library');
  await page.locator('#libraryRow-0').click();await page.locator('#libraryField-title').waitFor();assert.equal(await page.locator('#libraryField-title').inputValue(),state.items[0].title);
  if(name==='desktop'){
   for(const width of [640,641,900,901,1200,1201]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'library breakpoint '+width)}
   await page.setViewportSize({width:900,height:900});
   await page.waitForFunction(()=>document.querySelector('.sidebar').inert&&document.querySelector('.sidebar').getBoundingClientRect().right<=1);
   assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false');
   await page.locator('#menuToggle').click();await page.waitForFunction(()=>document.body.classList.contains('sidebar-open'));
   await page.setViewportSize({width:901,height:900});
   await page.waitForFunction(()=>!document.querySelector('.sidebar').inert&&!document.body.classList.contains('sidebar-open'));
   assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'true');
   await page.setViewportSize(viewport);
  }
  if(viewport.width<=900){
   await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=1);
   assert.equal(await page.locator('#quickSearch').evaluate(node=>node.getBoundingClientRect().right<=1),true,'closed sidebar controls must leave the viewport');
   await page.locator('#menuToggle').click();await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().left>=0);
   assert.equal(await page.locator('#closeSidebar').evaluate(node=>node.getBoundingClientRect().right<=document.querySelector('.sidebar').getBoundingClientRect().right),true,'sidebar controls must fit their panel');
   await page.locator('#closeSidebar').click();await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=1);
  }
  if(viewport.width<=900){await page.locator('#menuToggle').click();await page.waitForFunction(()=>document.body.classList.contains('sidebar-open'))}
  await page.locator('#addCollection').click();
  const collectionEditor=page.locator('#editor');await collectionEditor.waitFor();
  await collectionEditor.getByLabel('分类名称',{exact:true}).fill('浏览器验收分类');
  assert.equal(await collectionEditor.getByLabel('位置',{exact:true}).inputValue(),'');
  assert.equal(await collectionEditor.getByLabel('位置',{exact:true}).locator('option').first().textContent(),'我的文库');
  await page.locator('#cancelEditor').click();await collectionEditor.waitFor({state:'hidden'});
  await page.locator('#railSettings').click();const settings=page.getByRole('dialog',{name:'设置',exact:true});await settings.waitFor();
  await page.getByLabel('外观',{exact:true}).selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await settings.getByRole('button',{name:'账户',exact:true}).click();await settings.locator('#settingsAccountName').waitFor();
  assert.equal(await settings.locator('#settingsAccountName').textContent(),'测试用户');
  await settings.locator('.account-login-method').first().waitFor();
  await settings.getByRole('button',{name:'AI 服务',exact:true}).click();await settings.locator('[data-panel=ai]').waitFor();await settings.locator('.provider-list').waitFor({state:'attached'});
  await page.waitForFunction(()=>[...document.querySelectorAll('#settings [data-panel=ai] button')].filter(node=>node.textContent==='查看').length===2);
  const settingsDimensions=await settings.evaluate(node=>({viewport:node.clientWidth,document:node.scrollWidth,body:document.body.scrollWidth}));
  assert.ok(settingsDimensions.document<=settingsDimensions.viewport+2,name+' settings horizontal overflow');
  report.push({viewport:name,route:'settings',...settingsDimensions});await settings.screenshot({path:resolve(output,name+'-settings.png')});
  await settings.getByRole('button',{name:'通用',exact:true}).click();await page.getByLabel('外观',{exact:true}).selectOption('light');
  await page.getByRole('button',{name:'关闭设置',exact:true}).click();await settings.waitFor({state:'hidden'});
  if(viewport.width<=900){await page.locator('#closeSidebar').click();await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=1)}
  await page.getByRole('navigation',{name:'条目章节',exact:true}).getByRole('button',{name:'附件',exact:true}).click();
  const attach=page.getByRole('button',{name:'添加附件',exact:true});await attach.click();
  const picker=page.getByRole('dialog',{name:'最近使用',exact:true});await picker.waitFor();
  await picker.locator('input[type=file]').setInputFiles({name:'browser-fixture.txt',mimeType:'text/plain',buffer:Buffer.from('Local attachment fixture')});
  await picker.getByText('browser-fixture.txt',{exact:true}).waitFor();
  assert.equal(await picker.getByRole('button',{name:'打开',exact:true}).isEnabled(),true);
  const pickerDimensions=await picker.evaluate(node=>({viewport:node.clientWidth,document:node.scrollWidth,body:document.body.scrollWidth}));
  assert.ok(pickerDimensions.document<=pickerDimensions.viewport+2,name+' file picker horizontal overflow');
  report.push({viewport:name,route:'file-picker',...pickerDimensions});await picker.screenshot({path:resolve(output,name+'-file-picker.png')});
  await picker.getByRole('button',{name:'取消',exact:true}).click();await picker.waitFor({state:'detached'});
  console.log('Checking '+name);
  for(const route of ['library','notes','topics','subscriptions','bulletin','journals','wechat','web','map']){
   await page.evaluate(route=>{location.hash='#'+route},route);
   await page.waitForFunction(route=>document.body.dataset.view===route,route);
   await page.locator('#content > *').first().waitFor();await page.locator('.feature-loading').waitFor({state:'detached'});
   if(route==='notes'){await page.route('**/api/providers',r=>r.fulfill({json:{providers:[{id:'fixture-model',active:true,hasKey:true,model:'Test model',name:'Local fixture',revision:1}],secureStorage:true}}))}
   if(['notes','map','web','bulletin','journals','wechat'].includes(route)){
    const trigger=page.getByRole('button',{name:'问问资料库',exact:true});await trigger.click();
    const inline=page.getByRole('dialog',{name:'问问资料库',exact:true});await inline.waitFor();
    const question=inline.locator('#researchQuestion');await question.waitFor();
    assert.equal(await page.evaluate(()=>location.hash),'#'+route);
    await question.fill('Inline draft '+route);await question.press('Escape');await inline.waitFor({state:'detached'});
    assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
    await trigger.click();await inline.waitFor();await inline.locator('#researchQuestion').waitFor();
    assert.equal(await inline.locator('#researchQuestion').inputValue(),'Inline draft '+route);
    const bounds=await inline.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,bottom:el.getBoundingClientRect().bottom,height:innerHeight}));
    assert.ok(bounds.scroll<=bounds.width+2,name+' '+route+' inline overflow');assert.ok(bounds.bottom<=bounds.height,name+' inline outside viewport');
    report.push({screen:name,route:route+'-inline',document:bounds.scroll,viewport:bounds.width});
    await inline.screenshot({path:resolve(output,name+'-'+route+'-inline.png')});
    if(route==='notes'){
     let sends=0,release;
     const gate=new Promise(resolve=>{release=resolve});
     await page.route('**/api/research/chat',async r=>{sends++;const payload=r.request().postDataJSON();await gate;await r.fulfill({json:{conversation:{id:'chat-'+payload.requestId,revision:1,title:'Inline fixture',turns:[{id:'fixture-turn',requestId:payload.requestId,question:payload.question,status:'complete',answer:{text:'Inline response received',citations:[],followUps:[]}}]},session:null}})});
     await inline.locator('#aiResearchSearch').click();
     await page.waitForFunction(()=>!!document.querySelector('.research-live'));
     await inline.getByRole('button',{name:'收起资料库提问',exact:true}).click();
     await trigger.click();await inline.waitFor();release();
     await inline.getByText('Inline response received',{exact:true}).waitFor();
     assert.equal(sends,1,'reopening must not resubmit');assert.equal(await page.evaluate(()=>location.hash),'#notes');
     assert.equal(await page.locator('#notePage h1').textContent(),'测试笔记');
    }

    await inline.getByRole('button',{name:'收起资料库提问',exact:true}).click();
   }
   if(route==='notes'){
    await page.locator('#notePage h1').waitFor();assert.equal(await page.locator('#notePage h1').textContent(),'测试笔记');
    await page.getByRole('button',{name:'源代码模式',exact:true}).click();await page.locator('.note-source').waitFor();assert.equal(await page.locator('.note-source').inputValue(),state.notes[0].body);
    await page.getByRole('button',{name:'返回实时预览',exact:true}).click();await page.locator('#notePage h1').waitFor();
    if(viewport.width<=900){await page.locator('#menuToggle').click({timeout:5000});await page.waitForFunction(()=>document.body.classList.contains('sidebar-open'));await page.locator('#closeSidebar').click();assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false');await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=1&&document.querySelector('.rail').getBoundingClientRect().right<=1)}
   }
   if(route==='topics'){
    const create=page.getByRole('button',{name:'新建研究项目',exact:true});await create.click();
    const dialog=page.locator('#editor'),core=dialog.locator('[name=core]');await dialog.waitFor();
    assert.equal(await core.getAttribute('required'),'');
    await core.fill('哪些研究方法能提高证据质量？');await dialog.locator('[name=name]').fill('浏览器验收项目');
    await page.locator('#cancelEditor').click();await dialog.waitFor({state:'hidden'});
    await create.click();await dialog.waitFor();
    assert.equal(await core.inputValue(),'哪些研究方法能提高证据质量？');
    assert.equal(await dialog.locator('[name=name]').inputValue(),'浏览器验收项目');
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
   }
   if(route==='subscriptions'){
    if(viewport.width<=900){
     await page.getByRole('button',{name:'展开对话记录',exact:true}).click();
     await page.waitForFunction(()=>document.body.classList.contains('sidebar-open')&&document.querySelector('.sidebar').getBoundingClientRect().left>=0);
     assert.equal(await page.evaluate(()=>Boolean(document.elementFromPoint(150,innerHeight-24)?.closest('.sidebar'))),true,'navigation must remain above the composer');
     await page.locator('#closeSidebar').click();
     await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=1);
    }
    const input=page.getByRole('textbox',{name:'研究问题',exact:true});await input.fill('比较两种研究方法');
    await input.press('Shift+Enter');await input.pressSequentially('并说明适用条件');
    assert.equal(await input.inputValue(),'比较两种研究方法\n并说明适用条件');
    await page.locator('#researchModel').click();
    await page.locator('#researchModel').click();
    const trigger=page.locator('#researchAnswerStyle');await trigger.press('ArrowDown');
    const menu=page.getByRole('menu',{name:'回答方式',exact:true});await menu.waitFor();
    assert.equal(await page.getByRole('menuitemradio',{name:'自动',exact:true}).evaluate(node=>node===document.activeElement),true);
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await menu.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.querySelector('#researchAnswerStyle')?.getAttribute('aria-label')==='回答方式，当前为直接回答');
    assert.equal(await trigger.getAttribute('aria-label'),'回答方式，当前为直接回答');
    assert.equal(await trigger.evaluate(node=>node===document.activeElement),true);
    assert.equal(await input.inputValue(),'比较两种研究方法\n并说明适用条件');
    await input.fill('');
    assert.equal(await page.locator('#aiResearchSearch').isDisabled(),true);
   }
   if(route==='map')await page.locator('.wb-boot').waitFor({state:'detached',timeout:30000});
   assert.equal(await page.locator('#content').getByText('页面暂时无法加载',{exact:true}).count(),0,route);
   const dimensions=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
   assert.ok(dimensions.document<=dimensions.viewport+2,name+' '+route+' horizontal overflow');
   report.push({viewport:name,route,...dimensions});console.log(name+' '+route+' '+JSON.stringify(dimensions));
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:resolve(output,name+'-'+route+'.png')});
  }
  transferred=0;
  await page.evaluate(async()=>{const preview=await import('/attachment-preview.mjs');await preview.openPreview({id:'range-pdf',name:'large.pdf',mime:'application/pdf'},{userId:'fixture-user'})});
  const incremental=page.getByRole('dialog',{name:'文件阅读器'});
  await incremental.locator('.reader-text-layer').getByText('Evidence from two observatories',{exact:true}).waitFor();
  assert.ok(transferred<rangeBytes.length/2,`first page must render before full transfer: ${transferred}/${rangeBytes.length}`);
  await incremental.getByRole('button',{name:'下一页',exact:true}).click();await incremental.locator('.reader-text-layer').getByText('Second page loaded on demand',{exact:true}).waitFor();
  assert.ok(transferred<rangeBytes.length/2,'navigation must not force a whole file download');
  console.log(name,'incremental PDF bytes',transferred,'of',rangeBytes.length);
  await page.evaluate(async()=>{(await import('/attachment-preview.mjs')).closePreview()});
  // Open the same two-page PDF under a fresh ID so page two has never been visited.
  await page.evaluate(async()=>{
   window.paperRequests=[];
   const preview=await import('/attachment-preview.mjs');
   await preview.openPreview({id:'conversation-pdf',name:'paper.pdf',mime:'application/pdf'},{
    userId:'fixture-user',
    assist:async payload=>{
     window.paperRequests.push(payload);
     const source=payload.segments.find(segment=>segment.page===2);
     return {result:source?'全文回答 ['+source.id+']':'本页回答 [S1]'};
    }
   });
  });
  const paperReader=page.getByRole('dialog',{name:'文件阅读器'});
  await paperReader.locator('.reader-text-layer').getByText('Evidence from two observatories',{exact:true}).waitFor();
  for (const label of ['导航','阅读助手']) {
   const control=paperReader.locator('button[title="'+label+'"]');
   assert.equal(await control.locator('svg[aria-hidden=true]').count(),1);
   assert.equal(await control.innerText(),'');
  }
  assert.equal(await paperReader.getByText('证据图',{exact:true}).count(),0);
  await paperReader.getByRole('button',{name:'选文翻译和问答',exact:true}).click();
  const paperQuestion=paperReader.getByRole('textbox',{name:'阅读问题'});
  const paperSend=paperReader.getByRole('button',{name:'发送阅读问题',exact:true});
  const fullScope=paperReader.getByRole('button',{name:'提问范围：全文',exact:true});
  await fullScope.waitFor();
  await paperQuestion.fill('第二页写了什么？');
  await paperSend.click();
  await paperReader.locator('.reader-citation').first().waitFor();
  assert.equal(await paperQuestion.inputValue(),'');
  const pageControls=await paperReader.locator('.reader-paging').evaluate(node=>Array.from(node.children,c=>c.getBoundingClientRect().y+c.clientHeight/2));
  assert.ok(Math.max(...pageControls)-Math.min(...pageControls)<4);
  await paperReader.screenshot({path:resolve(output,name+'-paper-chat.png')});
  const fullRequest=await page.evaluate(()=>window.paperRequests[0]);
  assert.equal(fullRequest.operation,'ask');
  assert.equal(fullRequest.question,'第二页写了什么？');
  assert.equal(fullRequest.scope,'document');
  assert.deepEqual(fullRequest.history,[]);
  assert.ok(fullRequest.segments.some(segment=>segment.page===1&&segment.text.includes('observatories')));
  const pageTwo=fullRequest.segments.find(segment=>segment.page===2);
  assert.equal(pageTwo?.text,'Second page loaded on demand');
  assert.equal(await paperReader.getByRole('spinbutton',{name:'页码'}).inputValue(),'1');
  await fullScope.click();
  await paperReader.getByRole('button',{name:'提问范围：本页',exact:true}).waitFor();
  await paperQuestion.fill('这页提到哪些观测站？');
  await paperSend.click();
  await paperReader.getByText('本页回答',{exact:false}).waitFor();
  const pageRequest=await page.evaluate(()=>window.paperRequests[1]);
  assert.equal(pageRequest.question,'这页提到哪些观测站？');
  assert.equal(pageRequest.scope,'page');
  assert.deepEqual(pageRequest.history,[]);
  assert.ok(pageRequest.segments.length&&pageRequest.segments.every(segment=>segment.page===1));
  await paperReader.locator('.reader-assist-entry').first().locator('.reader-citation').click();
  await paperReader.locator('.reader-text-layer').getByText('Second page loaded on demand',{exact:true}).waitFor();
  await paperReader.locator('.reader-mark').first().waitFor();
  assert.equal(await paperReader.getByRole('spinbutton',{name:'页码'}).inputValue(),'2');
  await page.evaluate(async()=>{(await import('/attachment-preview.mjs')).closePreview()});
  await page.evaluate(async()=>{const reader=await import('/attachment-preview.mjs');await reader.openPreview({id:'fixture-pdf',name:'GW150914.pdf',mime:'application/pdf'},{userId:'fixture-user'})});
  const reader=page.getByRole('dialog',{name:'文件阅读器'});await reader.waitFor();
  await reader.locator('.reader-text-layer').getByText('Evidence from two observatories',{exact:true}).waitFor();
  await reader.locator('.reader-stage').focus();await page.keyboard.press('Control+f');
  await reader.getByRole('searchbox',{name:'搜索 PDF 文本'}).waitFor();
  assert.equal(await reader.getByRole('searchbox',{name:'搜索 PDF 文本'}).evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');assert.equal(await reader.isVisible(),true);
  assert.equal(await reader.locator('.reader-index').isVisible(),false);
  await reader.getByRole('button',{name:'全屏阅读',exact:true}).click();
  await reader.locator('.reader-stage').focus();await page.keyboard.press('Escape');
  assert.equal(await reader.isVisible(),true);assert.equal(await reader.getByRole('button',{name:'全屏阅读',exact:true}).getAttribute('aria-pressed'),'false');
  await reader.getByRole('button',{name:'目录和全文搜索',exact:true}).click();
  await reader.getByRole('searchbox',{name:'搜索 PDF 文本'}).fill('evidence');
  const hit=reader.getByRole('button',{name:'跳转搜索结果',exact:true});await hit.waitFor();await hit.click();
  assert.equal(await hit.getAttribute('aria-current'),'true');
  await reader.getByRole('button',{name:'跳转 Evidence',exact:true}).click();
  await reader.getByRole('button',{name:'选文翻译和问答',exact:true}).click();
  await reader.getByRole('textbox',{name:'阅读问题'}).fill('What evidence is on this page?');
  assert.equal(await reader.getByRole('button',{name:'发送阅读问题',exact:true}).isDisabled(),true);
  await reader.getByRole('button',{name:'关闭阅读助手',exact:true}).click();
  await page.keyboard.press('Escape');await reader.waitFor({state:'hidden'});
  await page.evaluate(async()=>{window.readerFixtureRequests=[];const preview=await import('/attachment-preview.mjs');preview.closePreview();await preview.openPreview({id:'fixture-pdf',name:'GW150914.pdf',mime:'application/pdf'},{userId:'fixture-user',noteAction:body=>{
   const save=document.createElement('button');save.textContent='保存为笔记';save.className='text-btn';
   save.onclick=()=>{window.savedGuide=body;save.disabled=true;save.textContent='已保存为笔记'};
   return save;
  },assist:async payload=>{window.readerFixtureRequests.push(payload);if(payload.question==='讲解本页')return {result:'研究问题｜如何区分引力波和本地干扰？[S1]\n原文依据｜同一信号先到达利文斯顿，约 7 毫秒后才到达汉福德。[S2]'};return {result:'Fixture answer '+window.readerFixtureRequests.length+' [S1]'}}})});
  await reader.waitFor();await reader.locator('.reader-text-layer').getByText('Evidence from two observatories',{exact:true}).waitFor();
  await reader.getByRole('button',{name:'选文翻译和问答',exact:true}).click();
  for(const question of ['First question','Second question']){
   await reader.getByRole('textbox',{name:'阅读问题'}).fill(question);
   await reader.getByRole('button',{name:'发送阅读问题',exact:true}).click();
   await reader.getByText('Fixture answer '+(question==='First question'?1:2),{exact:false}).waitFor();
  }
  assert.equal(await reader.locator('.reader-assist-entry').count(),2);
  const [firstQuestion,secondQuestion]=await page.evaluate(()=>window.readerFixtureRequests);
  assert.equal(firstQuestion.question,'First question');
  assert.deepEqual(firstQuestion.history,[]);
  assert.equal(secondQuestion.question,'Second question');
  assert.equal(secondQuestion.history.length,1);
  assert.equal(secondQuestion.history[0].question,firstQuestion.question);
  assert.match(secondQuestion.history[0].answer,/Fixture answer 1/);
  await reader.locator('.reader-citation').first().click();
  if(viewport.width>640){const separator=reader.getByRole('separator',{name:'调整阅读助手宽度'});await separator.focus();await page.keyboard.press('ArrowLeft');assert.equal(await separator.getAttribute('aria-valuenow'),'400')}
  await reader.getByRole('button',{name:'生成分步讲解'}).click();
  const guide=reader.locator('.reader-guide');await guide.waitFor();
  await reader.locator('.reader-mark').first().waitFor();
  const firstTop=await reader.locator('.reader-mark').first().evaluate(el=>el.offsetTop);
  await guide.getByRole('button',{name:'第 2 步 原文依据'}).click();
  await guide.locator('.guide-source').click();
  await reader.locator('.reader-mark').first().waitFor();
  assert.ok(await reader.locator('.reader-mark').first().evaluate(el=>el.offsetTop)>firstTop,'step two should highlight the second passage');
  const theme=await page.evaluate(()=>document.documentElement.dataset.theme);
  for(const appearance of ['light','dark']){
   await page.evaluate(value=>document.documentElement.dataset.theme=value,appearance);
   assert.equal(await guide.locator('[aria-current="step"]').textContent(),'原文依据');
   assert.ok(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1),name+' '+appearance+' guided reading overflow');
   await page.mouse.move(0,0);
   await reader.screenshot({path:resolve(output,name+'-guide-'+appearance+'.png')});
  }
  const focusGuide=guide.getByRole('button',{name:'专注讲解',exact:true});
  const player=reader.locator('.reader-guide.is-presenting');
  const checkPlayer=async mode=>{
   await player.waitFor();
   await reader.locator('.reader-mark').first().waitFor();
   const dimensions=await reader.locator('.reader-work').evaluate(work=>{
    const stage=work.querySelector('.reader-stage').getBoundingClientRect();
    const panel=work.querySelector('.reader-assist').getBoundingClientRect();
    const guide=work.querySelector('.reader-guide.is-presenting');
    return {viewport:guide.clientWidth,document:guide.scrollWidth,stageHeight:stage.height,
     overlap:stage.bottom-panel.top,overflow:panel.bottom-work.getBoundingClientRect().bottom};
   });
   assert.ok(dimensions.stageHeight>0&&dimensions.overlap<=1&&dimensions.overflow<=1,name+' '+mode+' player covers PDF or extends outside reader');
   assert.ok(dimensions.document<=dimensions.viewport+1,name+' '+mode+' player horizontal overflow');
   report.push({viewport:name,route:'reader-focus-'+mode,...dimensions});
   await page.mouse.move(0,0);
   await reader.screenshot({path:resolve(output,name+'-focus-'+mode+'.png')});
  };
  await focusGuide.click();
  for(const appearance of ['light','dark']){
   await page.evaluate(value=>document.documentElement.dataset.theme=value,appearance);
   await checkPlayer(appearance);
  }
  await page.keyboard.press('Escape');
  await focusGuide.waitFor();
  await focusGuide.click();
  const record=player.getByRole('button',{name:'记录这一步',exact:true});
  const draft=player.getByRole('textbox',{name:'本步笔记',exact:true});
  const firstStep=player.getByRole('button',{name:'第 1 步 研究问题'});
  const secondStep=player.getByRole('button',{name:'第 2 步 原文依据'});
  await record.click();
  await draft.fill('复核这段证据的适用范围');
  await firstStep.click();
  await draft.waitFor({state:'hidden'});
  await record.click();
  assert.equal(await draft.inputValue(),'');
  await secondStep.click();
  await record.click();
  assert.equal(await draft.inputValue(),'复核这段证据的适用范围');
  await checkPlayer('note');
  if(name==='mobile'){
   // Exercise the reduced space available to the document when a keyboard is shown.
   await page.setViewportSize({width:viewport.width,height:490});
   await draft.focus();
   await checkPlayer('compact');
   assert.equal(await draft.inputValue(),'复核这段证据的适用范围');
   await page.setViewportSize(viewport);
  }
  await player.getByRole('button',{name:'保存本步笔记',exact:true}).click();
  const stepNote=await page.evaluate(()=>window.savedGuide);
  assert.match(stepNote,/复核这段证据的适用范围/);
  assert.match(stepNote,/同一信号先到达利文斯顿/);
  assert.match(stepNote,/knowhow-source:/);
  assert.match(stepNote,/7 milliseconds/);
  assert.doesNotMatch(stepNote,/local disturbance/);
  assert.doesNotMatch(stepNote,/如何区分引力波/);
  assert.equal(await page.evaluate(()=>window.readerFixtureRequests.length),3);
  await player.getByRole('button',{name:'退出专注讲解',exact:true}).click();
  await focusGuide.waitFor();
  await page.evaluate(value=>{if(value)document.documentElement.dataset.theme=value;else delete document.documentElement.dataset.theme},theme);
  await guide.getByRole('button',{name:'保存为笔记',exact:true}).click();
  const fullGuide=await page.evaluate(()=>window.savedGuide);
  assert.match(fullGuide,/knowhow-source:/);
  assert.match(fullGuide,/如何区分引力波/);
  assert.match(fullGuide,/同一信号先到达利文斯顿/);
  if(name==='mobile'){
   await focusGuide.click();
   await player.getByRole('button',{name:'追问这一步'}).click();
  }else await guide.getByText('追问这一步').click();
  await reader.getByRole('button',{name:'取消本步追问'}).waitFor();
  assert.equal(await reader.getByRole('textbox',{name:'阅读问题'}).inputValue(),'');
  await reader.screenshot({path:resolve(output,name+'-guide.png')});
  await reader.getByRole('textbox',{name:'阅读问题'}).fill('请给出原文');
  await reader.getByRole('button',{name:'发送阅读问题'}).click();
  await reader.getByText('Fixture answer 4',{exact:false}).waitFor();
  const followUp=await page.evaluate(()=>window.readerFixtureRequests.at(-1));
  assert.equal(followUp.question,'请给出原文');
  assert.equal(followUp.scope,'step');
  assert.match(followUp.history.at(-1).answer,/同一信号先到达利文斯顿/);
  assert.deepEqual(followUp.segments.map(s=>s.id),['S2']);
  const assistantLayout=await reader.locator('.reader-assist').evaluate(el=>{const conversation=el.querySelector('.reader-assist-conversation').getBoundingClientRect(),footer=el.querySelector('.reader-assist-footer').getBoundingClientRect();return {conversationBottom:conversation.bottom,footerTop:footer.top,scroll:el.scrollWidth,width:el.clientWidth}});
  assert.ok(assistantLayout.conversationBottom<=assistantLayout.footerTop+1,name+' assistant footer overlaps answers');
  assert.ok(assistantLayout.scroll<=assistantLayout.width+2,name+' assistant horizontal overflow');
  const readerDimensions=await reader.evaluate(node=>({viewport:node.clientWidth,document:node.scrollWidth,body:document.body.scrollWidth}));
  assert.ok(readerDimensions.document<=readerDimensions.viewport+2,name+' reader horizontal overflow');
  report.push({viewport:name,route:'reader',...readerDimensions});
  await reader.screenshot({path:resolve(output,name+'-reader.png')});
  await reader.getByRole('textbox',{name:'阅读问题'}).focus();await page.keyboard.press('Escape');
  assert.equal(await reader.isVisible(),true);assert.equal(await reader.locator('.reader-assist').isVisible(),false);
  await page.keyboard.press('Escape');await reader.waitFor({state:'hidden'});
  await page.keyboard.press('Control+k');
  await page.locator('#searchInput').fill('正文与引用核对');
  await page.locator('.search-row').filter({hasText:'测试笔记'}).click();
  await page.locator('#notePage h1').filter({hasText:'测试笔记'}).waitFor();
  assert.deepEqual(errors,[],name+' browser errors');await context.close();
 }
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({screenshots:output,checks:report.length,overflow:report.filter(row=>row.document>row.viewport+2)},null,2));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
