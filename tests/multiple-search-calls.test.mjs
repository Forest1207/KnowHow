import test from 'node:test';
import assert from 'node:assert/strict';
import {encrypt,invoke} from '../lib/providers.mjs';
import {searchCall} from '../lib/research-dialogue.mjs';
import {planFromReply} from '../lib/research-ai.mjs';
const make=(id,name,args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
const a=make('a','search_web',{query:'Riemann hypothesis'}), b=make('b','search_web',{query:'Lean verification'});
test('provider ingress accepts bounded multi-tool dispatch and coalesces retransmitted identical IDs',async()=>{
 const E={PKM_PROVIDER_ENCRYPTION_KEY:'1'.repeat(64)}, owner='owner',id='model-id',base='https://provider.example.com/v1';
 const cipher=await encrypt(E,owner,id,'synthetic-only-key');
 E.DB={prepare(){return {bind(){return {
  first:async()=>({id,base_url:base,model:'test',name:'Test',encrypted_key:cipher}),
  run:async()=>({meta:{changes:1}})
 }}}}};
 const request={id,confirmed:true,prompt:'',expectedProviderId:id,expectedBaseUrl:base,expectedModel:'test',dialogue:true,messages:[{role:'user',content:'test'}],tools:[{type:'function',function:{name:'search_web'}}]};
 const fetcher=tool_calls=>async input=>{
  const url=new URL(input);
  if(url.hostname==='cloudflare-dns.com'){
   if(url.searchParams.get('type')==='AAAA')return Response.json({Status:0});
   return Response.json({Status:0,Answer:[{name:'provider.example.com.',type:1,data:'1.1.1.1'}]});
  }
  return Response.json({choices:[{finish_reason:'tool_calls',message:{content:null,tool_calls}}]});
 };
 const result=await invoke(E,owner,request,fetcher([a,b,a]));
 assert.deepEqual(result.toolCalls,[a,b]);
 await assert.rejects(invoke(E,owner,request,fetcher([a,{...b,id:'a'}])),/同一标识/);
 await assert.rejects(invoke(E,owner,{...request,tools:[]},fetcher([a,b])),/不允许再次检索/);
});
test('same-topic publication calls combine synonyms and revalidate against the original request',()=>{
 const q='检索关于帕金森病的论文';
 const out=searchCall({toolCalls:[
  make('a','search_publications',{question:q,field:'biomedicine',concepts:[{name:'Parkinson',source:'帕金森病',terms:['Parkinson disease']}]}),
  make('b','search_publications',{question:q,field:'biomedicine',concepts:[{name:"Parkinson's disease",source:'帕金森病',terms:["Parkinson's disease",'Parkinson disease']}]})
 ]});
 const plan=planFromReply(JSON.stringify(out.args),{question:q});
 assert.equal(plan.blocks.length,1);
 assert.equal(plan.blocks[0].length,2);
 assert.equal(out.call.id,'a');
});
