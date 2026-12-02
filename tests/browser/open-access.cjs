// Opt-in live integration check. Uses only the seeded local workspace and a public arXiv PDF.
// Start npm run dev and seed-local.mjs first; run OA_LIVE_TEST=1 node tests/browser/open-access.cjs.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {chromium}=require('playwright');
if(process.env.OA_LIVE_TEST!=='1'){console.log('SKIP live download test (set OA_LIVE_TEST=1)');process.exit(0)}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(60000);
try{
 await page.goto('http://127.0.0.1:5173/signin-with-chatgpt?return_to=%2F');await page.getByRole('tab',{name:'知识域',exact:true}).waitFor();
 const session=await (await page.request.get('http://127.0.0.1:5173/api/session')).json(),headers={'Origin':'http://127.0.0.1:5173','X-PKM-User':session.user.id};
 const api=async(method,path,data)=>{const response=await page.request.fetch('http://127.0.0.1:5173'+path,{method,headers,data,timeout:60000}),body=await response.json();assert.ok(response.ok(),JSON.stringify(body));return body};
 const stamp=Date.now(),itemId='oa-test-'+stamp,projectId='oa-project-'+stamp,questionId='q-'+stamp,current=await api('GET','/api/state');
 current.state.items.push({id:itemId,title:'原文下载验证 '+stamp,authors:'Vaswani et al.',date:'2017',type:'article',doi:'',arxiv:'1706.03762',pdfUrl:'https://arxiv.org/pdf/1706.03762',url:'https://arxiv.org/abs/1706.03762',abstract:'',note:'',tags:[],collectionIds:[],links:[],attachments:[],versions:[]});
 let saved=await api('PUT','/api/state',{state:current.state,revision:current.revision});
 saved=await api('PATCH','/api/projects/'+projectId,{revision:saved.revision,requestId:'create-'+stamp,operation:{type:'create',title:'下载验证 '+stamp,question:'检验公开原文下载',questionId}});
 await api('PATCH','/api/projects/'+projectId,{revision:saved.revision,requestId:'link-'+stamp,operation:{type:'record.save',record:{id:'link-'+stamp,kind:'item',sourceId:itemId,questionId,text:'原文下载验证'}}});
 await page.reload();await page.getByRole('tab',{name:'知识域',exact:true}).click();await page.getByRole('button',{name:'下载验证 '+stamp,exact:true}).click();await page.getByRole('button',{name:'资料',exact:true}).click();
 await page.getByRole('button',{name:'下载并保存',exact:true}).click();await page.getByRole('link',{name:'下载原文',exact:true}).waitFor();
 const state=await api('GET','/api/state'),item=state.state.items.find(i=>i.id===itemId);assert.equal(item.attachments.length,1);const attachment=item.attachments[0];assert.ok(attachment.size>100000);assert.equal(attachment.mime,'application/pdf');
 const bytesResponse=await page.request.get('http://127.0.0.1:5173/api/attachments/'+attachment.id);assert.ok(bytesResponse.ok());const bytes=await bytesResponse.body();assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert.equal(bytes.length,attachment.size);console.log('PASS actual public PDF fetched, saved in local storage, and retrieved ('+bytes.length+' bytes)');
 const duplicate=await api('POST','/api/identifiers/attach',{itemId,candidate:{arxiv:'1706.03762',pdfUrl:item.pdfUrl}});assert.equal(duplicate.state.items.find(i=>i.id===itemId).attachments.length,1);console.log('PASS repeated download does not create duplicate attachments');
 await page.reload();await page.getByRole('tab',{name:'知识域',exact:true}).click();await page.getByRole('button',{name:'下载验证 '+stamp,exact:true}).click();await page.getByRole('button',{name:'资料',exact:true}).click();
 const event=page.waitForEvent('download');await page.getByRole('link',{name:'下载原文',exact:true}).click();const download=await event,downloaded=fs.readFileSync(await download.path());assert.equal(crypto.createHash('sha256').update(downloaded).digest('hex'),crypto.createHash('sha256').update(bytes).digest('hex'));console.log('PASS reload retains attachment and browser download matches stored PDF byte-for-byte');
 assert.deepEqual(errors,[]);console.log('PASS no browser runtime errors');
}catch(error){console.error(error);console.error((await page.locator('body').innerText()).slice(-3000));process.exitCode=1}finally{await browser.close()}})();
