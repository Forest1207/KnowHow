import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDialogueTopic} from '../lib/dialogue-topic.mjs';
import {runDialogue, dialogueModelOptions} from '../lib/research-dialogue.mjs';
import {planFromReply} from '../lib/research-ai.mjs';
const rules = {presentationOnly:q=>q==='中文回答',avoidSearch:/不要联网/};
for (const [prior,q,target,subject] of [
  ['介绍 EVA2 RNA 大模型','检索网络信息','web','EVA2 RNA 大模型'],
  ['HPSE 是什么？','找相关论文','publications','HPSE'],
  ['BindCraft2 如何工作？','查一下最新版本','web','BindCraft2'],
  ['介绍两个模型 A 和 B','检索','clarify','A、B'],
  ['', '联网查一下','clarify','哪个主题'],
  ['不要联网，直接解释','继续','offline',''],
]) test(q,()=>{
  const turns=prior?[{id:'1',question:prior,status:'complete'}]:[];
  const input={question:q,mode:'auto'};
  const r=resolveDialogueTopic({turns},input,rules);
  if(target==='clarify')return assert.ok(r.clarification.includes(subject));
  if(target==='offline')return assert.ok(r.offline);
  assert.equal(r.topic,subject);
  assert.equal(dialogueModelOptions({...input,question:r.question,searchTarget:r.searchTarget},{hasWeb:true}).toolChoice.function.name,'search_'+target);
  if(target==='publications'){
    const plan=planFromReply(JSON.stringify({concepts:[{source:'wrong',name:'wrong',terms:['wrong']}]}),{question:r.question,fallbackTopic:r.topic});
    assert.deepEqual(plan.blocks,[['HPSE']]);
  }
});

test('saved topic reaches web provider while history retains the original follow-up', async () => {
  let payload;
  const db = {prepare(sql){return {bind(...args){return {
    first:async()=>payload ? {payload,expires_at:Date.now()+60000} : null,
    run:async()=>{
      if (sql.startsWith('INSERT')) payload=args[2];
      if (sql.startsWith('UPDATE')) {assert.equal(payload,args[3]);payload=args[0];}
      return {meta:{changes:1}};
    }
  }}}}};
  const calls=[];
  const deps={db,owner:'owner',callModel:async()=>({result:'回答',model:'mock'}),
    runWeb:async(query)=>{calls.push(query);return {rows:[],sources:[]}}};
  const input={requestId:'first-001',confirmed:true,expectedModel:'mock',expectedBaseUrl:'mock',expectedProviderId:'mock',question:'介绍 EVA2 RNA 大模型'};
  const first=await runDialogue({...deps,input:{...input,mode:'chat'}});
  assert.equal(first.conversation.activeTopic.sourceTurnId,first.turn.id);
  const next=await runDialogue({...deps,input:{...input,requestId:'second-001',conversationId:first.conversation.id,revision:first.conversation.revision,question:'检索网络信息'}});
  assert.equal(next.turn.status,'complete',next.turn.answer.text);
  assert.equal(next.turn.action,'web');
  assert.equal(next.turn.question,'检索网络信息');
  assert.equal(next.conversation.activeTopic.sourceTurnId,first.turn.id);
  assert.deepEqual(calls,['EVA2 RNA 大模型']);
});
