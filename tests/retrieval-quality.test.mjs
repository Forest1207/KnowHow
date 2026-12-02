import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {dialogueModelOptions,runDialogue,validateDialogueRequest} from '../lib/research-dialogue.mjs';
import {planFromReply} from '../lib/research-ai.mjs';
import {researchSearchOutcome,runResearchSearch} from '../lib/research-search.mjs';
import {runWebRetrieval} from '../lib/web-retrieval.mjs';

const payload=(question,other={})=>({question, requestId:crypto.randomUUID(),confirmed:true,
  expectedProviderId:'demo',expectedBaseUrl:'https://example.org',expectedModel:'demo',...other});

test('search honors the requested result type and covers plain-language search prompts',()=>{
  const name=q=>dialogueModelOptions(validateDialogueRequest(payload(q)),{hasWeb:true}).toolChoice?.function?.name;
  assert.equal(name('推荐几篇写好引言的文章'), 'search_publications');
  assert.equal(name('请联网检索关于因果发现的论文'), 'search_publications');
  assert.equal(name('搜索 EVA2 RNA 大模型的发布页'), 'search_web');
  assert.equal(name('EVA2 RNA 大模型是什么？'), 'search_web');
  assert.equal(name('看一下 https://github.com/ZakuZakuu/papergraph'), 'search_web');
  assert.equal(name('不联网，EVA2 RNA 模型是什么？'), undefined);
  assert.equal(name('ECF 是什么？'), undefined);
});

test('literal model identifier survives a generic model expansion',()=>{
  const question='找 EVA2 RNA 大模型的相关论文';
  const data={field:'interdisciplinary',concepts:[{name:'RNA model',source:'EVA2 RNA 大模型',terms:['RNA language model','RNA foundation model']}]};
  const plan=planFromReply(JSON.stringify(data),{question});
  assert.equal(plan.blocks[0][0],'EVA2');
  assert.equal(plan.queries.crossref,'EVA2');
});

test('phrase fallback retains all concepts and date filters; loose Crossref hits do not become evidence',async()=>{
  const europe=[], cross=[];
  const result=await runResearchSearch({question:'Example comparison',blocks:[['causal discovery','structure learning'],['clinical data','medical records']],sources:['europepmc','crossref'],yearFrom:2020,yearTo:2024},{
    fetchText:async u=>{
      assert.equal(u.hostname,'www.ebi.ac.uk');
      europe.push(u.searchParams.get('query'));
      return Response.json(europe.length===1?{hitCount:0,resultList:{result:[]}}:
        {hitCount:1,resultList:{result:[{id:'pmc-demo',source:'PPR',title:'Causal methods for discovery with clinical cohort data',doi:'10.1234/demo',firstPublicationDate:'2023-05-02'}]}});
    },
    crossrefFetch:async u=>{
      cross.push(u.searchParams.get('query'));
      return Response.json({message:{items:[{title:['An introduction to discovery'],DOI:'10.1234/noise'}],'total-results':1}});
    }
  });
  assert.equal(europe.length,2);
  assert.match(europe[1],/TITLE_ABS:"causal" AND TITLE_ABS:"discovery"/);
  assert.match(europe[1],/TITLE_ABS:"clinical" AND TITLE_ABS:"data"/);
  assert.match(europe[1],/FIRST_PDATE:\[2020-01-01 TO 2024-12-31\]/);
  assert.deepEqual(cross,['causal discovery clinical data','structure learning medical records']);
  assert.equal(result.steps[0].kind,'phrase_retry');
  assert.deepEqual(result.candidates.map(c=>c.doi),['10.1234/demo']);
  assert.equal(result.candidates[0].rank.matchedConcepts,2);
  assert.equal(researchSearchOutcome(result),'complete');
});

test('strict user expressions are not silently discarded during fallback',async()=>{
  const calls=[];
  const result=await runResearchSearch({blocks:[['causal discovery'],['clinical data']],sources:['europepmc'],
    expressions:{europepmc:'TITLE_ABS:"causal discovery" AND OPEN_ACCESS:Y'}},{fetchText:async url=>{
      calls.push(url.searchParams.get('query'));
      return Response.json({hitCount:0,resultList:{result:[]}});
    }});
  assert.deepEqual(calls,['TITLE_ABS:"causal discovery" AND OPEN_ACCESS:Y']);
  assert.equal(researchSearchOutcome(result),'empty');
});

test('upstream hit counts with missing returned records cannot count as a clean search',async()=>{
  const noRecords=await runResearchSearch({blocks:[['example']],sources:['pubmed','europepmc']},{
    fetchText:async u=>{
      if(u.pathname.endsWith('esearch.fcgi'))return Response.json({esearchresult:{count:'1',idlist:['123']}});
      if(u.pathname.endsWith('efetch.fcgi'))return new Response('<PubmedArticleSet></PubmedArticleSet>');
      return Response.json({hitCount:1,resultList:{result:[]}});
    }
  });
  assert.deepEqual(noRecords.sources.map(s=>[s.source,s.error]),[['pubmed','invalid_response'],['europepmc','invalid_response']]);
  assert.equal(researchSearchOutcome(noRecords),'failed');
});

test('direct repository destinations use exact official metadata instead of noisy repository search',async()=>{
  const urls=[];
  const q='查一下 GitHub 的 ZakuZakuu/papergraph';
  const result=await runWebRetrieval({},q,{question:q,fetcher:async input=>{
    const u=new URL(input);urls.push(u);
    if(u.hostname==='api.github.com')return Response.json({full_name:'ZakuZakuu/papergraph',html_url:'https://github.com/ZakuZakuu/papergraph',description:'Evidence graph'});
    return new Response('<rss><channel></channel></rss>');
  }});
  assert.equal(urls.filter(u=>u.hostname==='api.github.com').length,1);
  assert.equal(urls[0].pathname,'/repos/ZakuZakuu/papergraph');
  assert.equal(result.rows[0].url,'https://github.com/ZakuZakuu/papergraph');
  const malformed=await runWebRetrieval({},'example',{fetcher:async u=>u.hostname.includes('wikipedia')
    ? Response.json({error:{code:'test'}}) : new Response('<rss><channel></channel></rss>')});
  assert.equal(malformed.sources.find(s=>s.source==='Wikipedia').status,'error');
});

test('zero results stay silent only when all sources completed',async()=>{
  for(const failed of [false,true]){
    const native=new DatabaseSync(':memory:');
    try{
      native.exec('CREATE TABLE research_sessions(id TEXT PRIMARY KEY,owner TEXT,payload TEXT,created_at INTEGER,expires_at INTEGER)');
      const db={prepare(sql){const st=native.prepare(sql);return {bind(...args){return {first:async()=>st.get(...args),run:async()=>({meta:st.run(...args)})}}}}};
      const question='检索帕金森病论文';
      const r=await runDialogue({db,owner:'owner',input:payload(question),runSearch:async plan=>({plan,steps:[],candidates:[],
         sources:[{source:'pubmed',status:failed?'failed':'ok'},{source:'europepmc',status:'ok'}]}),
        callModel:async (_,input,opts)=>{
          assert.equal(opts.synthesis,false);
          return {model:'test',toolCalls:[{type:'function',id:'search-1',function:{name:'search_publications',
            arguments:JSON.stringify({question,field:'biomedicine',concepts:[{name:'Parkinson',source:'帕金森病',terms:['Parkinson disease']}]})}}]};
        }});
      if(failed){assert.equal(r.turn.status,'error');assert.match(r.turn.answer.text,/PubMed.*检索未完成/);}
      else{assert.equal(r.turn.answer.silent,true);assert.equal(r.turn.answer.text,'');}
    }finally{native.close()}
  }
});
