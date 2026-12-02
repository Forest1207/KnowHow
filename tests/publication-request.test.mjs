import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveDialogueTopic} from '../lib/dialogue-topic.mjs';
import {planFromReply} from '../lib/research-ai.mjs';
import {planResearch,runResearchSearch} from '../lib/research-search.mjs';
const rules={presentationOnly:()=>false,avoidSearch:/不要联网/};
const resolve=(prior,q)=>resolveDialogueTopic({turns:[],activeTopic:prior?{text:prior,sourceTurnId:'1'}:null},{question:q,mode:'auto'},rules);
for(const [prior,q,term,kind] of [
 ['CAR-T','检索综述文献','CAR-T','review'],
 ['HPSE','找最新综述','HPSE','review'],
 ['EVA2','搜索相关论文','EVA2',null],
 ['因果发现','找系统综述','causal discovery','systematic review'],
 ['糖萼损伤','查原始研究','glycocalyx injury','primary research'],
 ['', '检索综述文献','',null],
])test(q+' '+prior,async()=>{
 const r=resolve(prior,q);if(!prior)return assert.ok(r.clarification);
 assert.equal(r.topic,prior);assert.equal(r.searchTarget,'publications');
 const concepts=[{source:'综述',name:'Review',terms:['review article']}];
 if(term!==prior)concepts.push({source:prior,name:prior,terms:[term]});
 const plan=planFromReply(JSON.stringify({concepts}),{question:r.question,scopeText:r.topic,fallbackTopic:r.topic,publicationTypes:r.publicationTypes,sortBy:r.sortBy,sources:['pubmed','europepmc','crossref']});
 assert.ok(plan.blocks.flat().includes(term));assert.ok(!plan.blocks.flat().includes('review article'));
 assert.equal(plan.publicationTypes?.[0]||null,kind);assert.deepEqual(planResearch(plan).queries,plan.queries);
 if(kind){assert.match(plan.queries.pubmed,/Publication Type/);assert.ok(plan.queries.crossref.includes(term));assert.ok(plan.queries.crossref.includes(kind))}
 if(prior==='HPSE'){
  const urls=[];const fetcher=async u=>{urls.push(u);return Response.json(u.hostname.includes('ncbi')?{esearchresult:{count:'0',idlist:[]}}:u.hostname.includes('ebi')?{hitCount:0,resultList:{result:[]}}:{message:{items:[],'total-results':0}})};
  await runResearchSearch(plan,{fetchText:fetcher,crossrefFetch:fetcher});
  assert.equal(urls.length,3);assert.ok(urls.every(u=>decodeURIComponent(u.search).includes('HPSE')));
  assert.equal(urls.find(u=>u.hostname.includes('ncbi')).searchParams.get('sort'),'pub date');
  assert.equal(urls.find(u=>u.hostname.includes('crossref')).searchParams.get('sort'),'published');
 }
});
test('explicit new subject and trial design',()=>{
 for(const [label,kind] of [['Meta 分析','meta-analysis'],['荟萃分析','meta-analysis'],['随机对照试验','randomized controlled trial'],['临床试验','clinical trial'],['预印本','preprint']]){
  const r=resolve('旧主题','查找 HPSE 的'+label);assert.equal(r.topic,'HPSE');assert.deepEqual(r.publicationTypes,[kind]);
 }
});
