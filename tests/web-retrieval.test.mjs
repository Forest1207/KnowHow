import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {webIntent,webQuery,runWebRetrieval,parseNews} from '../lib/web-retrieval.mjs';
import {dialogueModelOptions,runDialogue,webAnswer} from '../lib/research-dialogue.mjs';
const question='黎曼猜想已经被解决了';
const htmlClay='<main><p class="meta-tag">Active</p><div class="text-area">Description of the Riemann Hypothesis on the official problem page.</div></main>';
const htmlLean='<main><p>On November 20, 2026, an independently checked Lean proof was released.</p></main>';
const xml='<rss><channel><item><title>Claim reported &amp; discussed</title><link>https://news.example.com/example?utm_source=foo</link><source>News provider</source></item></channel></rss>';
const sources=[{title:'Clay',url:'https://claymath.org/riemann',source:'Clay',evidenceLevel:'web_page',excerpt:'Active'},
{title:'Lean',url:'https://leanprover-community.github.io/riemann',source:'Lean',evidenceLevel:'web_page',excerpt:'Independent proof check'}];
function database(){
 const native=new DatabaseSync(':memory:');
 native.exec('CREATE TABLE research_sessions(id TEXT PRIMARY KEY,owner TEXT,payload TEXT,created_at INTEGER,expires_at INTEGER);');
 return {prepare(sql){const query=native.prepare(sql);return {bind(...args){return {first:async()=>query.get(...args),run:async()=>({meta:query.run(...args)})}}}}};
}
const input=(q=question)=>({question:q,mode:'auto',requestId:'web-research-c01',confirmed:true,expectedProviderId:'p',expectedModel:'demo',expectedBaseUrl:'https://api.example.com'});
test('route current claims and new named models to web but preserve literature and explicit no-search',()=>{
 assert.equal(webIntent({question}),true);
 assert.equal(webIntent({question:'介绍 EVA2 RNA 大模型'}),true);
 assert.equal(webIntent({question:'解释质数是什么'}),false);
 assert.equal(webIntent({question:'不联网解释质数'}),false);
 assert.equal(dialogueModelOptions(input('不要查，黎曼猜想已经被解决了？'),{hasWeb:true}).tools,undefined);
 assert.equal(dialogueModelOptions(input('检索黎曼猜想的相关论文'),{hasWeb:true}).toolChoice.function.name,'search_publications');
 assert.equal(dialogueModelOptions(input(question),{hasWeb:true}).toolChoice.function.name,'search_web');
});
test('retrieves the original authority pages and never opens discovered URLs',async()=>{
 const urls=[];
 const result=await runWebRetrieval({},'Riemann Hypothesis',{question,fetcher:async(url,init)=>{
  const u=String(url);urls.push(u);assert.equal(init.redirect,'manual');
  return new Response(u.includes('claymath')?htmlClay:u.includes('leanprover')?htmlLean:xml);
 }});
 assert.equal(urls.length,3);
 assert.match(result.rows[0].excerpt,/status shown.*Active/i);
 assert.match(result.rows[1].excerpt,/independently checked/);
 assert.equal(result.rows[2].evidenceLevel,'web_headline');
 assert.doesNotMatch(result.rows[2].url,/utm_source/);
 assert.equal(parseNews(xml)[0].title,'Claim reported & discussed');
 assert.equal(webQuery('foo@example.com report'),null);
 assert.equal(webQuery('https://example.org/private?token=x'),null);
});
test('full dialogue saves live citations and does not create a paper result or invented citation',async()=>{
 const db=database(),stages=[];
 const result=await runDialogue({db,owner:'u',input:input(),runSearch:()=>assert.fail('queried papers'),runWeb:async query=>{
  assert.equal(query,'Riemann Hypothesis');return {rows:sources,sources:[],coverage:'public_news_and_source_indexes'};
 },callModel:async (messages,b,opt)=>{
  stages.push(opt.synthesis);
  if(!opt.synthesis){assert.equal(opt.toolChoice.function.name,'search_web');return {model:'test',result:'',toolCalls:[{id:'web1',type:'function',function:{name:'search_web',arguments:'{"query":"Riemann Hypothesis"}'}}]}}
  assert.equal(messages.filter(x=>x.role==='tool').length,1);
  return {model:'test',result:'Lean 有独立检查的证明 [2]。Clay 页面仍标为 Active [1]。'};
 }});
 assert.deepEqual(stages,[false,true]);
 assert.equal(result.session,null);
 assert.equal(result.turn.action,'web');
 assert.equal(result.turn.answer.citations.length,2);
 assert.equal(result.turn.answer.followUps.length,0);
 assert.equal(result.turn.answer.citations[0].url,sources[1].url);
 assert.throws(()=>webAnswer({result:'伪造一个来源 [99]'},sources),/来源引用/);
});
test('failed retrieval does not echo a premise as fact or invoke unsourced synthesis',async()=>{
 let calls=0;
 const result=await runDialogue({db:database(),owner:'u',input:input(),runWeb:async()=>({rows:[],sources:[{source:'test',status:'error'}]}),callModel:async()=>{
  calls++;return {model:'test',toolCalls:[{id:'web1',type:'function',function:{name:'search_web',arguments:'{"query":"Riemann Hypothesis"}'}}]};
 }});
 assert.equal(calls,1);assert.match(result.turn.answer.text,/没能.*核实/);
});

const call=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
test('one response with parallel web calls keeps a single synthesis and deduplicates query terms',async()=>{
 let searches=0,modelCalls=0;
 const result=await runDialogue({db:database(),owner:'u',input:input(),runSearch:()=>assert.fail('wrong search channel'),
  runWeb:async(query,context)=>{searches++;assert.equal(query,'Riemann hypothesis');assert.deepEqual(context.additionalQueries,['Lean Mathlib verification','Clay Mathematics Institute Riemann']);return {rows:sources,sources:[]}},
  callModel:async (messages,_,opt)=>{modelCalls++;if(opt.synthesis){
   const replay=messages.find(x=>x.role==='assistant');
   assert.deepEqual(replay.tool_calls.map(x=>x.id),['web-1']);
   assert.equal(messages.find(x=>x.role==='tool').tool_call_id,'web-1');
   return {model:'test',result:'Lean 已核验 [2]，Clay 列为 Active [1]。'};
  }
  return {model:'test',toolCalls:[
   call('paper-first','search_publications',{question:'Riemann hypothesis',concepts:[]}),
   call('web-1','search_web',{query:'Riemann hypothesis'}),
   call('web-2','search_web',{query:'RIEMANN HYPOTHESIS'}),
   call('web-3','search_web',{query:'Lean Mathlib verification'}),
   call('web-4','search_web',{query:'Clay Mathematics Institute Riemann'}),
   call('web-5','search_web',{query:'Unused fourth query'})
  ]};}
 });
 assert.equal(searches,1);assert.equal(modelCalls,2);
 assert.equal(result.turn.status,'complete');assert.equal(result.turn.answer.citations.length,2);
});
test('bounded web fan-out shares direct authorities and merges per-provider statuses',async()=>{
 const launched=[];
 const result=await runWebRetrieval({},'Riemann hypothesis',{question,additionalQueries:['Riemann Hypothesis','Lean verification','not sent'],fetcher:async(url)=>{
  url=String(url);launched.push(url);
  if(url.includes('claymath'))return new Response(htmlClay);
  if(url.includes('leanprover'))return new Response(htmlLean);
  if(url.includes('verification'))return new Response('',{status:503});
  return new Response(xml);
 }});
 assert.equal(launched.length,4);
 assert.equal(launched.filter(x=>x.includes('claymath')).length,1);
 assert.equal(launched.filter(x=>x.includes('leanprover')).length,1);
 assert.equal(result.sources.find(x=>x.source.includes('Google')).status,'partial');
 assert.equal(result.rows.length,3);
});
