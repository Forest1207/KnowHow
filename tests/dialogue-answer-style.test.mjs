import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {dialogueAnswerStyle, dialogueModelOptions, handleDialogueRequest, validateDialogueRequest} from '../lib/research-dialogue.mjs';

const owner = 'test-owner';
const payload = (question, overrides = {}) => ({question, requestId:crypto.randomUUID(), confirmed:true,
  expectedProviderId:'test', expectedBaseUrl:'https://provider.example/v1', expectedModel:'demo', ...overrides});
const noSearch = () => assert.fail('unexpected retrieval');

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('CREATE TABLE research_sessions(id TEXT PRIMARY KEY,owner TEXT,payload TEXT,created_at INTEGER,expires_at INTEGER)');
  const db = {prepare(sql) {const query=sqlite.prepare(sql);return {bind(...args){return {
    first:async()=>query.get(...args),run:async()=>({meta:query.run(...args)})};}};}};
  return {sqlite, post:async (values, overrides) => {
    const request = new Request('https://knowhow.example/api/research/chat',{method:'POST',body:JSON.stringify(values)});
    const response=await handleDialogueRequest({request,path:'/api/research/chat',owner,db,body:r=>r.json(),
      runSearch:noSearch,runWeb:noSearch,...overrides});
    assert.equal(response.status,200);
    return response.json();
  }};
}

test('automatic modes classify style without overriding verification or explicit no-search',()=>{
  const q = question=>validateDialogueRequest(payload(question));
  for(const [question,mode] of [['ECF 是什么？','direct'],['详细讲解 ECF 如何变化','teach'],
    ['HPSE 与异种移植内皮糖萼损伤之间有哪些直接证据？','research'],['帮我更新仓库','execute']]) {
    assert.equal(dialogueAnswerStyle(q(question)),mode);
  }
  assert.equal(dialogueAnswerStyle(q('继续讲'),{previousStyle:'teach'}),'teach');
  assert.equal(dialogueModelOptions(q('ECF 是什么？'),{hasWeb:true}).tools,undefined);
  assert.equal(dialogueModelOptions(q('不联网检索，解释 ECF'),{hasWeb:true}).tools,undefined);
  assert.equal(dialogueModelOptions(q('黎曼猜想已经被证明了吗？'),{hasWeb:true}).toolChoice.function.name,'search_web');
  assert.equal(dialogueModelOptions(q('根据上面的文献，有哪些直接证据？'),{hasWeb:true}).tools,undefined);
  assert.throws(()=>validateDialogueRequest(payload('ECF',{answerStyle:'not-a-style'})),/回答方式无效/);
});

test('manual reply style reaches model and next turn keeps conversation context',async()=>{
  const {post,sqlite}=setup();
  try {
    const initial=await post(payload('ECF 是什么？',{answerStyle:'teach'}),{callModel:async(messages,input,opt)=>{
      assert.equal(input.answerStyle,'teach');
      assert.equal(opt.tools,undefined);
      assert.match(messages[0].content,/Define unfamiliar terms/);
      return {model:'demo',result:'ECF 是细胞外液。可以把它想成细胞周围的环境。'};
    }});
    assert.equal(initial.turn.process.answerStyle,'teach');
    const next=await post(payload('继续讲',{conversationId:initial.conversation.id,revision:initial.conversation.revision}),{
      callModel:async messages=>{
        assert.match(messages[0].content,/Define unfamiliar terms/);
        assert.equal(messages.find(m=>m.role==='assistant').content, initial.turn.answer.text);
        return {model:'demo',result:'细胞外液包括血浆和组织液。'};
      }});
    assert.equal(next.turn.process.answerStyle,'teach');
  } finally {sqlite.close()}
});

test('research synthesis keeps inline citations; simple question in the same thread need not re-read results',async()=>{
  const {post,sqlite}=setup();
  const question='HPSE 与异种移植内皮糖萼损伤之间有哪些直接证据？';
  try {
    const first=await post(payload(question),{runSearch:async plan=>({plan,candidates:[{id:'p1',title:'Mock study',abstract:'A synthetic source for this test.',source:'Crossref',url:'https://doi.org/10.1234/test'}],sources:[{source:'crossref',status:'ok'}],steps:[]}),
      callModel:async (messages,_,opt)=>{
        if(!opt.synthesis){
          assert.equal(opt.toolChoice.function.name,'search_publications');
          return {model:'demo',toolCalls:[{type:'function',id:'search-1',function:{name:'search_publications',arguments:JSON.stringify({question,field:'biomedicine',concepts:[{name:'HPSE',source:'HPSE',terms:['heparanase']}]})}}]};
        }
        assert.match(messages[0].content,/Integrate findings around the question, not by paper/);
        assert.equal(messages.filter(m=>m.role==='tool').length,1);
        return {model:'demo',result:'这项模拟研究支持一个有限的结论 [1]。'};
      }});
    assert.equal(first.turn.status,'complete',first.turn.answer.text);
    assert.equal(first.turn.answer.citations[0].title,'Mock study');
    const second=await post(payload('ECF 是什么？',{conversationId:first.conversation.id,revision:first.conversation.revision}),{
      callModel:async(messages,_,opt)=>{
        assert.equal(opt.tools,undefined);
        assert.match(messages[0].content,/first sentence/);
        assert.equal(messages.some(m=>m.content?.startsWith('Current source material')),false);
        return {model:'demo',result:'ECF 是细胞外液。<followups>["接下来呢？"]</followups>'};
      }});
    assert.equal(second.turn.answer.text,'ECF 是细胞外液。');
    assert.deepEqual(second.turn.answer.citations,[]);
    assert.deepEqual(second.turn.answer.followUps,[]);
  } finally {sqlite.close()}
});
