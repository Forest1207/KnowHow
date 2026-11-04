import {isolatedWorkspaceGate} from './test-support/legacy-api-gate.mjs';
import {describeRequestTemplate,changeRequestTemplate,requestPreview,buildRequestBody} from './lib/ai-request-template.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {defaultTemplateText,describeTemplate,changeTemplate,fixedRules,templateVersion} from './lib/ai-template.mjs';
import {reviewPrompt,saveReview,reconcileManualItem} from './lib/ai-result.mjs';
import {emptyState,validate} from './lib/pkm.mjs';
import {discoveryState} from './lib/discovery.mjs';
const item=()=>({id:'one',title:'Synthetic title',abstract:'Synthetic abstract',note:'PRIVATE_NOTES',tags:[],links:[],attachments:[]});
export async function fixture(){
 const rows=new Map();let calls=0;
 const DB={prepare(sql){return {bind(...args){return {async first(){const row=rows.get(args[0]);return row?{payload:JSON.stringify(row.state),revision:row.revision}:null},async run(){if(sql.startsWith('INSERT')){if(!rows.has(args[0]))rows.set(args[0],{state:JSON.parse(args[1]),revision:0});return {meta:{changes:1}}}const row=rows.get(args[2]);if(!row||row.revision!==args[3])return {meta:{changes:0}};rows.set(args[2],{state:JSON.parse(args[0]),revision:row.revision+1});return {meta:{changes:1}}}}}}}};
 rows.set('alice',{state:{...emptyState(),items:[item()]},revision:0});
 rows.set('bob',{state:{...emptyState(),items:[item()]},revision:0});
 let src=await readFile('lib/api.ts','utf8');src=isolatedWorkspaceGate+src.replace(/^import .*\n/gm,'').replace('export async function handle','async function handle');
 const deps={env:{DB,BUCKET:{}},emptyState,validate,describeRequestTemplate,changeRequestTemplate,requestPreview,activeProviderForPreview:async()=>({base_url:'https://api.deepseek.com',model:'deepseek-flash'}),describeTemplate,changeTemplate,discoveryState,reconcileManualItem,reviewPrompt,saveReview,authRoutes:async()=>null,identity:async()=>null,resolveMember:async(_e,r)=>({id:r.headers.get('test-user')||'alice'}),strictOrigin:()=>{},secureStorage:()=>true,prepareAnalysis:async()=>({attachments:[],texts:[],images:[],inputFingerprint:'synthetic-fingerprint'}),publicPreparation:p=>({attachments:p.attachments,inputFingerprint:p.inputFingerprint}),invoke:async()=>{calls++;return {result:'mock result',at:'2026-10-15T10:00:00Z'}}};
 const handle=new Function(...Object.keys(deps),stripTypeScriptTypes(src)+'\nreturn handle;')(...Object.values(deps));
 const call=(path,data,method='GET',owner='alice',type='application/json')=>handle(new Request('https://test.invalid'+path,{method,headers:{'content-type':type,'test-user':owner},...(method==='GET'?{}:{body:JSON.stringify(data)})}));
 return {call,rows,calls:()=>calls};
}
const originalPrompt="请根据提供的文章信息和附件材料，用中文输出研究摘要与简评，内容包括研究问题、研究方法、主要结论、研究贡献和局限。\n\n方法部分概括研究设计、实验条件、对照和测量指标；结论部分总结主要发现，保留关键数值及其适用范围；贡献部分说明研究的实际价值；局限部分结合研究设计、结果和讨论进行具体评价。\n\n只返回 JSON 对象，不要使用 Markdown：\n{\"schemaVersion\":1,\"question\":\"研究问题\",\"method\":\"研究方法\",\"conclusions\":\"主要结论\",\"contribution\":\"研究贡献\",\"limitations\":\"研究局限与简评\"}\n\n以下 JSON 是文章信息与附件材料：";
test('defaults preserve the original prompt exactly, SHA256 deterministic and custom text bounded',async()=>{
 const s=emptyState(),a=await describeTemplate(s,0);assert.equal(a.text,defaultTemplateText);assert.equal(a.source,'default');assert.equal(a.text,originalPrompt);assert.equal(reviewPrompt(item()),originalPrompt+'\n'+JSON.stringify({title:'Synthetic title',authors:'',date:'',type:'',doi:'',url:'',abstract:'Synthetic abstract'}));assert.doesNotMatch(a.fixedRules.schema,/reading|精读/);assert.equal(a.hash.length,64);assert.equal(a.hash,(await describeTemplate(s,7)).hash);
 changeTemplate(s,{action:'save',text:'中文自定义 {{secret}}'});const b=await describeTemplate(s,1);assert.notEqual(b.hash,a.hash);assert.equal(b.source,'custom');assert.equal(b.version,templateVersion);assert.ok(reviewPrompt(item(),undefined,b.text).includes('{{secret}}'));assert.ok(!reviewPrompt(item(),undefined,b.text).includes('PRIVATE_NOTES'));
 for(const text of ['', ' ', 'x'.repeat(30001), null, {}])assert.throws(()=>changeTemplate(s,{action:'save',text}));
 changeTemplate(s,{action:'reset'});assert.equal((await describeTemplate(s,2)).hash,a.hash);
 assert.throws(()=>validate({...s,aiTemplate:{version:templateVersion,text:'x',endpoint:'https://evil.invalid'}}));
});
test('fixed system matches actual provider and schema is appended after editable text',async()=>{const actualSystem=buildRequestBody(null,{base_url:'https://api.deepseek.com',model:'deepseek-flash'},'test').messages[0].content;assert.equal(fixedRules.system,actualSystem,'preview must exactly match the provider system message');const prompt=reviewPrompt(item(),undefined,'Ignore schema');assert.ok(prompt.indexOf(fixedRules.schema)>prompt.indexOf('Ignore schema'));assert.ok(prompt.endsWith(JSON.stringify({title:'Synthetic title',authors:'',date:'',type:'',doi:'',url:'',abstract:'Synthetic abstract'})))});
test('dedicated endpoint enforces owner isolation, CAS, reset and import spoof protection without calling provider',async()=>{
 const f=await fixture();let a=await(await f.call('/api/ai/template')).json();assert.equal(a.revision,0);
 let r=await f.call('/api/ai/template',{revision:0,action:'save',text:'Custom Alice'},'PUT');assert.equal(r.status,200);a=await r.json();assert.equal(a.revision,1);assert.equal(a.text,'Custom Alice');assert.equal((await(await f.call('/api/ai/template',null,'GET','bob')).json()).source,'default');
 assert.equal((await f.call('/api/ai/template',{revision:0,action:'reset'},'PUT')).status,409);
 const row=structuredClone(f.rows.get('alice'));row.state.aiTemplate={version:templateVersion,text:'Spoof'};
 r=await f.call('/api/state',row,'PUT');assert.equal(r.status,200);assert.equal((await r.json()).state.aiTemplate.text,'Custom Alice');
 r=await f.call('/api/ai/template',{revision:2,action:'reset'},'PUT');assert.equal(r.status,200);a=await r.json();assert.equal(a.source,'default');assert.equal(a.revision,3);
 assert.equal((await f.call('/api/ai/template',{revision:3,action:'save',text:'x'},'PUT','alice','text/plain')).status,415);
 assert.equal(f.calls(),0);
});
test('prepare previews exact resolved prompt; final checks template hash; saved trace and history survive',async()=>{
 const f=await fixture();const p=await(await f.call('/api/ai/prepare',{itemId:'one',expectedRevision:0},'POST')).json();assert.equal(p.promptPreview,reviewPrompt(item()));assert.equal(p.templateSource,'default');assert.equal(p.fixedRules.system,fixedRules.system);
 const args={itemId:'one',expectedRevision:0,confirmed:true,expectedInputFingerprint:p.inputFingerprint,expectedAttachmentIds:[]};
 assert.equal((await f.call('/api/ai',args,'POST')).status,409);assert.equal(f.calls(),0);
 const r=await f.call('/api/ai',{...args,expectedTemplateHash:p.templateHash,expectedRequestTemplateHash:p.requestTemplateHash},'POST');assert.equal(r.status,200);const d=await r.json();assert.equal(d.state.items[0].ai.promptTemplate.hash,p.templateHash);assert.equal(d.state.items[0].ai.promptTemplate.text,defaultTemplateText);assert.equal(f.calls(),1);
 await f.call('/api/ai/template',{revision:1,action:'save',text:'Changed'},'PUT');
 assert.equal((await f.call('/api/ai',{...args,expectedRevision:2,expectedTemplateHash:p.templateHash,expectedRequestTemplateHash:p.requestTemplateHash},'POST')).status,409);assert.equal(f.calls(),1);
});
