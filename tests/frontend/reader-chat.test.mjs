import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readerMessages} from '../../lib/reader-chat.mjs';

const input = {
  operation:'ask',
  scope:'document',
  segments:[
    {id:'S1',page:1,text:'An evaluation'},
    {id:'S2',page:1,text:'Three cohorts'},
    {id:'S3',page:8,text:'Results [12]'}
  ],
  history:[{question:'用了几个队列？',answer:'三个。'}],
  question:'为什么？\n可以用例子解释吗？'
};

test('reader sends page text and ordinary exchanges without a template or role injection',()=>{
  assert.deepEqual(readerMessages(input),[
    {role:'user',content:'[第 1 页]\n\nAn evaluation\n\nThree cohorts\n\n[第 8 页]\n\nResults [12]'},
    {role:'user',content:'用了几个队列？'},
    {role:'assistant',content:'三个。'},
    {role:'user',content:input.question}
  ]);
});

test('only an explicit translation operation adds a translation request',()=>{
  const segments=[{id:'S1',text:'这里是选文',page:7}];
  assert.deepEqual(readerMessages({operation:'translate',segments,targetLanguage:'en'}),[
    {role:'user',content:'这里是选文'}, {role:'user',content:'翻译成英文'}
  ]);
  assert.throws(()=>readerMessages({...input,operation:'translate'}),{status:400});
});

test('reader bounds transcript and source identity before invoking a provider',()=>{
  for(const invalid of [
    {history:[{question:'a',answer:'b',role:'system'}]},
    {history:[{question:'a',answer:'o'.repeat(24000)}]},
    {history:Array(13).fill(input.history[0])},
    {segments:[input.segments[0],input.segments[0]]},
    {segments:[{id:'S1',page:0,text:'missing'}]},
    {segments:[{id:'S1',text:'x',indices:[1]}]},
    {segments:[]}, {question:' '}, {scope:'unknown'}
  ])assert.throws(()=>readerMessages({...input,...invalid}),{status:400});
  const segments=Array.from({length:4},(_,i)=>({id:'S'+(i+1),page:i+1,text:'a'.repeat(18000)}));
  assert.equal(readerMessages({...input,segments}).at(-1).content,input.question);
  assert.throws(()=>readerMessages({...input,segments,scope:'page'}),{status:400});
  assert.throws(()=>readerMessages({...input,segments:[...segments,{id:'S5',text:'x'}]}),{status:400});
});
