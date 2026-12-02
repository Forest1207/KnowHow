// Optional browser suite: requires Playwright and a local seeded dev server.
// Uses synthetic records only; do not point this test at production.
const path=require('node:path');
const fs=require('node:fs');
const artifacts=path.resolve(process.env.PROJECT_UI_ARTIFACTS||'.tmp/project-ui');
fs.mkdirSync(artifacts,{recursive:true});
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:fs.existsSync('/usr/bin/chromium')?{executablePath:'/usr/bin/chromium'}:{}),headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 try{
  await page.goto('http://127.0.0.1:5173/signin-with-chatgpt?return_to=%2F');await page.getByRole('tab',{name:'知识域',exact:true}).waitFor();
  const session=await (await page.request.get('http://127.0.0.1:5173/api/session')).json(),headers={'Origin':'http://127.0.0.1:5173','X-PKM-User':session.user.id};
  const api=async(method,path,data)=>{const response=await page.request.fetch('http://127.0.0.1:5173'+path,{method,headers,data});const body=await response.json();assert.ok(response.ok(),JSON.stringify(body));return body};
  const s=await api('GET','/api/state'),suffix=Date.now().toString(),itemId='fixture-'+suffix,title='验证文献-'+suffix;
  s.state.items.push({id:itemId,title,authors:'A',date:'2026',type:'article',doi:'',url:'https://example.org/paper',abstract:'治疗组改善了主要终点，但样本量有限。',note:'',tags:[],collectionIds:[],links:[],attachments:[],versions:[],ai:{status:'not_connected'}});
  await api('PUT','/api/state',{state:s.state,revision:s.revision});await page.reload();await page.getByRole('tab',{name:'知识域',exact:true}).click();
  await page.getByRole('button',{name:'新建研究项目',exact:true}).click();await page.getByLabel('核心研究问题',{exact:true}).fill('这种疗法是否改善主要终点？');await page.getByLabel('项目简称（选填）',{exact:true}).fill('验证项目-'+suffix);
  const save=async()=>{await page.locator('#saveEditor').click();await page.locator('#editor').waitFor({state:'hidden'})};
  await save();await page.getByRole('button',{name:'研究问题',exact:true}).click();
  await page.getByRole('button',{name:'添加结论',exact:true}).click();await page.getByLabel('内容',{exact:true}).fill('目前观察到改善，仍需要更大样本验证。');await save();
  await page.getByRole('button',{name:'添加证据',exact:true}).click();await page.getByLabel('这条证据支持什么具体论述？',{exact:true}).fill('主要终点有所改善');await page.getByLabel('选择来源',{exact:true}).selectOption({label:title});await page.getByLabel('选择后粘贴准确摘录（最多 2000 字，可留空保存元数据）',{exact:true}).fill('治疗组改善了主要终点');await page.locator('select[name^="stance:"]').selectOption('支持');await save();
  assert.ok(await page.locator('.project-evidence-column').filter({has:page.getByRole('heading',{name:'支持',exact:true})}).getByText('主要终点有所改善',{exact:true}).count());
  await page.getByRole('button',{name:'添加下一步任务',exact:true}).click();await page.getByLabel('内容',{exact:true}).fill('核对统计功效');await page.getByLabel('截止日期（选填）',{exact:true}).fill('2020-01-01');await save();
  await page.getByRole('button',{name:'关联资料',exact:true}).click();await page.getByLabel('资料',{exact:true}).selectOption({label:'文献 · '+title});await save();
  await page.getByRole('button',{name:'资料',exact:true}).click();await page.getByRole('button',{name:'未读',exact:true}).click();await page.getByLabel('阅读状态',{exact:true}).selectOption('已读');await save();await page.getByRole('button',{name:'总览',exact:true}).click();assert.match(await page.locator('#content').innerText(),/1\/1/);
  await page.screenshot({path:path.join(artifacts,'project-overview.png'),fullPage:true});
  console.log('PASS desktop creation, evidence source/stance, task due date and explicit reading status');
  const latest=await api('GET','/api/state'),project=latest.state.topics.find(t=>t.title==='验证项目-'+suffix),questionId=project.project.questions[0].id;
  await page.getByRole('button',{name:'研究问题',exact:true}).click();await page.getByRole('button',{name:'添加下一步任务',exact:true}).click();await page.getByLabel('内容',{exact:true}).fill('冲突后保留的草稿');
  await api('PATCH','/api/projects/'+project.id,{revision:latest.revision,requestId:'other-'+suffix,operation:{type:'question.save',question:{id:questionId,kind:'question',status:'研究中',text:'另一页面更新后的问题'}}});
  await page.locator('#saveEditor').click();await page.getByText('资料已在其他页面更新，请载入最新项目后核对草稿；未覆盖任何云端内容',{exact:true}).waitFor();assert.equal(await page.getByLabel('内容',{exact:true}).inputValue(),'冲突后保留的草稿');
  await page.getByRole('button',{name:'载入最新项目，保留草稿',exact:true}).click();await page.getByText('已载入最新项目。请对照下方云端内容核对草稿，再明确保存。',{exact:true}).waitFor();await save();console.log('PASS stale project revision rejects save and preserves form for explicit review');
  const updated=await api('GET','/api/state');updated.state.items.find(i=>i.id===itemId).abstract='摘要已更新。';await api('PUT','/api/state',{state:updated.state,revision:updated.revision});await page.reload();await page.getByRole('tab',{name:'知识域',exact:true}).click();await page.getByRole('button',{name:'验证项目-'+suffix,exact:true}).click();await page.getByRole('button',{name:'研究问题',exact:true}).click();await page.getByText('来源已更新，待复核',{exact:true}).waitFor();assert.ok(await page.getByText('治疗组改善了主要终点',{exact:true}).count());console.log('PASS original excerpt remains intact when source changes');
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'添加结论',exact:true}).click();await page.getByLabel('内容',{exact:true}).fill('移动端验证结论');await save();await page.screenshot({path:path.join(artifacts,'project-mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);console.log('PASS mobile add/edit flow and no horizontal overflow');
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'添加下一步任务',exact:true}).click();await page.getByLabel('内容',{exact:true}).fill('超时重试不重复创建');
  let lost=false;
  await page.route('**/api/projects/*',async route=>{if(!lost){lost=true;await route.fetch();await route.abort('failed')}else await route.continue()});
  await page.locator('#saveEditor').click();await page.getByRole('button',{name:'重试原操作',exact:true}).waitFor();
  assert.equal(await page.getByLabel('内容',{exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'重试原操作',exact:true}).click();await page.locator('#editor').waitFor({state:'hidden'});
  const savedState=await api('GET','/api/state');assert.equal(savedState.state.topics.find(t=>t.id===project.id).project.records.filter(r=>r.text==='超时重试不重复创建').length,1);
  console.log('PASS browser lost-acknowledgement retry saves exactly one task');
  assert.deepEqual(errors,[]);console.log('PASS no browser runtime errors');
 }catch(e){console.error(e);console.log((await page.locator('body').innerText()).slice(-5000));await page.screenshot({path:path.join(artifacts,'project-failure.png'),fullPage:true});process.exitCode=1}finally{await browser.close()}
})();
