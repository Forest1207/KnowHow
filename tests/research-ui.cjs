// Browser acceptance with explicit API fixtures; this is not a live AI test.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 let conversation=null,job=null,finish=false,submits=0,streamReads=0;
 page.on('pageerror',e=>errors.push(e.message));
 const send=(route,value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
 const terminal=()=>{if(!conversation.turns.length){conversation.turns.push({id:'turn-one',requestId:job.requestId,question:job.question,status:job.status==='cancelled'?'error':'complete',answer:{text:job.text,citations:[],limitations:[],followUps:[]},createdAt:new Date().toISOString()});conversation.branches=[{id:'turn-one',parentId:null,question:job.question,status:'complete'}];conversation.revision++}};
 await page.route('**/api/state',async route=>{const response=await route.fetch(),data=await response.json();data.capabilities.researchJobs=true;await send(route,data)});
 await page.route('**/api/providers',route=>send(route,{secureStorage:true,providers:[{id:'fixture',name:'交互测试模型',model:'fixture',baseUrl:'https://example.org/v1',protocol:'openai',active:true,hasKey:true}]}));
 await page.route('**/api/research/**',async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname;
  if(path==='/api/research/conversations')return send(route,{conversations:conversation?[{id:conversation.id,title:conversation.title,updatedAt:new Date().toISOString(),turnCount:conversation.turns.length,hits:[]}]:[],nextOffset:null});
  if(path==='/api/research/jobs'&&request.method()==='POST'){
   const input=request.postDataJSON();submits++;
   conversation={id:'chat-'+input.requestId,title:input.question,revision:0,turns:[],branches:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),temporary:false};
   job={id:'fixture-job',conversationId:conversation.id,requestId:input.requestId,question:input.question,status:'running',phase:'正在组织回答',text:'部分回答',sequence:1};
   return send(route,{job,conversation},202);
  }
  if(path==='/api/research/jobs')return send(route,{job});
  if(path.endsWith('/cancel')){job.status='cancelled';finish=true;terminal();return send(route,{job})}
  if(path.endsWith('/events')){
   streamReads++;
   if(finish){if(job.status!=='cancelled'){job.status='completed';job.text='方差衡量数据相对均值的离散程度。'}terminal()}
   const event='id: 1\nevent: snapshot\ndata: '+JSON.stringify({text:job.text,phase:job.phase})+'\n\n'+(finish?'id: 2\nevent: terminal\ndata: '+JSON.stringify(job)+'\n\n':'');
   return route.fulfill({contentType:'text/event-stream',body:event});
  }
  if(path.startsWith('/api/research/conversations/'))return send(route,{conversation,session:null});
  return send(route,{error:'unhandled fixture route'},404);
 });
 try{
  await page.goto('http://127.0.0.1:5173/signin-with-chatgpt?return_to=%2F');
  await page.getByRole('tab',{name:'检索',exact:true}).click();
  await page.locator('#researchQuestion').fill('什么是方差？');
  await page.locator('#researchQuestion').press('Enter');
  await page.locator('#researchStreamingText').getByText('部分回答',{exact:true}).waitFor();
  assert.equal(submits,1);
  await page.getByRole('tab',{name:'资料库',exact:true}).click();
  await page.getByRole('tab',{name:'检索',exact:true}).click();
  await page.locator('#researchStreamingText').waitFor();finish=true;
  await page.locator('.research-answer-text').getByText('方差衡量数据相对均值的离散程度。',{exact:true}).waitFor();
  assert.equal(submits,1);assert.ok(streamReads>=2);
  await page.getByRole('button',{name:'新对话',exact:true}).click();finish=false;
  await page.locator('#researchQuestion').fill('停止测试');await page.locator('#researchQuestion').press('Enter');
  await page.locator('#researchStreamingText').waitFor();
  await page.getByRole('button',{name:'停止生成',exact:true}).click();
  await page.getByRole('button',{name:'重试',exact:true}).waitFor();assert.equal(job.status,'cancelled');assert.equal(submits,2);
  const search=page.getByRole('searchbox',{name:'搜索全部对话'});await search.fill('停止');await page.waitForTimeout(500);assert.equal(await search.inputValue(),'停止');assert.equal(await search.evaluate(e=>e===document.activeElement),true);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);console.log('PASS UI fixture: incremental text, navigation/resume without resubmit, stop, searchable history, mobile layout, no runtime errors');
 }catch(error){console.error(error);console.log((await page.locator('body').innerText()).slice(-4000));process.exitCode=1}
 finally{await browser.close()}
})();
