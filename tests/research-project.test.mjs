import test from 'node:test';
import assert from 'node:assert/strict';
import {validate,emptyState} from '../lib/pkm.mjs';
import {dialogueMessages,dialogueEvidence} from '../lib/research-dialogue.mjs';
const topic={id:'p',title:'项目',level:0,question:'旧问题'};
const question={id:'q',text:'待研究的问题',kind:'gap',status:'研究中'};
function workspace(records=[]){return {...emptyState(),topics:[{...topic,project:{questions:[question],records}}]}}
test('legacy topics survive unchanged',()=>assert.deepEqual(validate({...emptyState(),topics:[topic]}).topics,[topic]));
test('project questions and linked records round trip',()=>{
 const records=['item','note','evidence','claim','task'].map(kind=>({id:kind,kind,questionId:'q',sourceId:'source',text:'内容',sources:[{title:'来源',url:'https://example.org',quote:'原文'}]}));
 const state=workspace(records);assert.deepEqual(validate(state).topics,state.topics);
});
test('reject dangling question links and unsourced evidence',()=>{
 assert.throws(()=>validate(workspace([{id:'a',kind:'task',questionId:'missing',text:'任务'}])));
 assert.throws(()=>validate(workspace([{id:'a',kind:'evidence',questionId:'q',text:'判断'}])));
});
test('project chat carries project context and keeps the actual question',()=>{
 const messages=dialogueMessages({turns:[]},{question:'还缺什么证据？',projectContext:'问题一：证据不足',mode:'auto'},dialogueEvidence(null));
 assert.ok(messages.some(m=>m.content.includes('问题一：证据不足')));assert.equal(messages.at(-1).content,'还缺什么证据？');
});
