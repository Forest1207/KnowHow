import {openPreview} from '/attachment-preview.mjs';
const fetchJSON=name=>fetch('./'+name+'.json').then(r=>r.json());
await openPreview({id:'synthetic-papergraph-qa',name:'SynthNet.pdf'},{
 userId:'synthetic-papergraph-qa',
 fetcher:()=>fetch('./fixture.pdf'),
 papergraph:async ()=>async(stage,payload)=>{
  if(stage==='inventory'){const coverage=await fetchJSON('coverage-plan');coverage.paper_id=payload.paper_id;return {coverage,inventory:{results:[],structures:[],claims:[]}}}
  if(stage==='graph'){const graph=await fetchJSON('graph');graph.paper.paper_id=payload.paper_id;return graph}
  if(stage==='localize')return {format_version:'papergraph-localization/0.1',locale:'zh-CN',paper:{summary:'合成测试论文'},nodes:{art_synthnet:{label:'合成网络'}}};
  throw Error('Unexpected stage '+stage+': '+JSON.stringify(payload.errors));
 }
});
