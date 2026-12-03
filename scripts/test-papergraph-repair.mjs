import test from 'node:test';
import assert from 'node:assert/strict';
import {generateEvidenceGraph} from '../public/papergraph/reader.mjs';
const paper_id='pdf_test';
const graph=()=>({paper:{paper_id},evidence_spans:[],nodes:[],edges:[],gaps:[],provenance_routes:[],contribution_groups:[],headline_scan:[],result_region_scan:[]});
const coverage={format_version:'paper-evidence-coverage/0.1',paper_id,headline_locations:[],headline_obligations:[],result_regions:[]};
const pdf={numPages:1,fingerprints:['test'],getPage:async()=>({getTextContent:async()=>({items:[{str:'An authoritative source sentence.',transform:[12,0,0,12,20,700],width:300,hasEOL:true}]})})};
async function run(initial,repaired=graph(),signal=new AbortController().signal){
 const calls=[];let validations=0;
 const promise=generateEvidenceGraph({pdf,attachment:{id:'test'},signal,progress:()=>{},validate:async()=>{validations++;return {valid:true}},openModel:async()=>async(stage,payload)=>{
  calls.push({stage,payload});
  if(stage==='inventory')return {coverage,inventory:{}};
  if(stage==='graph')return initial;
  if(stage==='review')return repaired;
  if(stage==='localize')throw Error('Translation unavailable');
 }});
 return {promise,calls,get validations(){return validations}};
}
for(const [name,broken] of [['wrong paper',{...graph(),paper:{paper_id:'different'}}],['missing citations',({...graph(),evidence_spans:undefined})],['null citation',{...graph(),evidence_spans:[null]}],['null graph',null]])test(name+' reaches targeted repair',async()=>{
 const r=await run(broken);const result=await r.promise;
 assert.equal(result.graph.paper.paper_id,paper_id);
 assert.deepEqual(r.calls.map(x=>x.stage),['inventory','graph','review','localize']);
 const repair=r.calls.find(x=>x.stage==='review').payload;
 assert.ok(repair.errors.length);assert.equal(repair.paper_id,paper_id);assert.deepEqual(repair.coverage,{...coverage,frozen_before_graph:true});assert.ok(repair.spans[0].text.includes('authoritative'));
 assert.equal(r.validations,1);
});
test('failed repair stops without localization or an invalid graph',async()=>{
 const r=await run(null,null);await assert.rejects(r.promise,/未通过 PaperGraph 校验/);
 assert.deepEqual(r.calls.map(x=>x.stage),['inventory','graph','review']);assert.equal(r.validations,0);
});
test('valid graph does not trigger an extra model repair',async()=>{const r=await run(graph());await r.promise;assert.deepEqual(r.calls.map(x=>x.stage),['inventory','graph','localize']);});
test('cancelled generation does not call model',async()=>{const c=new AbortController();c.abort();const r=await run(graph(),graph(),c.signal);await assert.rejects(r.promise,{name:'AbortError'});assert.deepEqual(r.calls,[]);});
