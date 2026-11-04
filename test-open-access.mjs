import test from 'node:test';
import assert from 'node:assert/strict';
import {abstractFromInvertedIndex,enrichIdentifierResult,downloadOpenAccessPdf} from './lib/open-access.mjs';

test('reconstructs an OpenAlex inverted abstract in order',()=>{
 const abstract=abstractFromInvertedIndex({Sensitive:[0],probing:[3],temperature:[5],variations:[4],of:[1],on:[6],nanometre:[2],scales:[7]});
 assert.equal(abstract,'Sensitive of nanometre probing variations temperature on scales');
});

test('enrichment fills a missing abstract and an open-access PDF',async()=>{
 const calls=[];
 const result=await enrichIdentifierResult({candidates:[{title:'Paper',doi:'10.1234/x',abstract:''}]},{fetchImpl:async url=>{calls.push(url.href);if(url.hostname.includes('europepmc'))return new Response(JSON.stringify({resultList:{result:[]}}),{headers:{'content-type':'application/json'}});return new Response(JSON.stringify({results:[{abstract_inverted_index:{An:[0],abstract:[1]},best_oa_location:{pdf_url:'https://example.org/paper.pdf',license:'cc-by'},open_access:{is_oa:true}}]}),{headers:{'content-type':'application/json'}})}});
 assert.equal(calls.length,2);assert.match(calls[0],/europepmc/);assert.match(calls[1],/api\.openalex\.org\/works/);
 assert.equal(result.candidates[0].abstract,'An abstract');
 assert.equal(result.candidates[0].pdfUrl,'https://example.org/paper.pdf');
 assert.equal(result.candidates[0].oa,true);
 assert.equal(result.candidates[0].license,'cc-by');
});

test('Europe PMC supplies a biomedical abstract and PDF before OpenAlex',async()=>{
 const result=await enrichIdentifierResult({candidates:[{title:'Paper',doi:'10.1234/x',abstract:''}]},{fetchImpl:async url=>new Response(JSON.stringify({resultList:{result:[{doi:'10.1234/x',pmcid:'PMC123',isOpenAccess:'Y',abstractText:'<h4>Background</h4>An abstract.',fullTextUrlList:{fullTextUrl:[{availabilityCode:'OA',documentStyle:'pdf',url:'https://europepmc.org/articles/PMC123?pdf=render'}]}}]}}),{headers:{'content-type':'application/json'}})});
 assert.equal(result.candidates[0].abstract,'Background An abstract.');
 assert.equal(result.candidates[0].pdfUrl,'https://europepmc.org/articles/PMC123?pdf=render');
 assert.equal(result.candidates[0].pmcid,'PMC123');
});

test('arXiv candidates get a direct PDF without OpenAlex',async()=>{
 const result=await enrichIdentifierResult({candidates:[{title:'Attention',arxiv:'1706.03762',abstract:'Known'}]},{fetchImpl:async()=>{throw Error('network should not run')}});
 assert.equal(result.candidates[0].pdfUrl,'https://arxiv.org/pdf/1706.03762.pdf');
 assert.equal(result.candidates[0].oa,true);
});

test('downloads only a bounded PDF and derives a safe filename',async()=>{
 const body=new Uint8Array([37,80,68,70,45,49,46,55,10]);
 const result=await downloadOpenAccessPdf({arxiv:'2401.01234',title:'A/B: title?'},{fetchImpl:async()=>new Response(body,{headers:{'content-type':'application/pdf','content-disposition':'attachment; filename="paper.pdf"'}})});
 assert.equal(result.bytes.length,body.length);
 assert.equal(result.filename,'paper.pdf');
 assert.deepEqual([...result.bytes], [...body]);
 await assert.rejects(downloadOpenAccessPdf({arxiv:'2401.01234'},{fetchImpl:async()=>new Response('<html>blocked</html>',{headers:{'content-type':'text/html'}})}),/不是 PDF/);
});

test('falls back to the PLoS PDF when Europe PMC blocks the download',async()=>{
 const body=new Uint8Array([37,80,68,70,45,49,46,55,10]);
 const result=await downloadOpenAccessPdf({doi:'10.1371/journal.pone.0000308',title:'Plague paper'},{fetchImpl:async url=>{
  if(url.hostname==='www.ebi.ac.uk')return new Response(JSON.stringify({resultList:{result:[{doi:'10.1371/journal.pone.0000308',pmcid:'PMC1817752',isOpenAccess:'Y',fullTextUrlList:{fullTextUrl:[{availabilityCode:'OA',documentStyle:'pdf',url:'https://europepmc.org/articles/PMC1817752?pdf=render'}]}}]}}),{headers:{'content-type':'application/json'}});
  if(url.hostname==='europepmc.org')return new Response('blocked',{status:403});
  if(url.hostname==='journals.plos.org')return new Response(body,{headers:{'content-type':'application/pdf'}});
  return new Response('not found',{status:404});
 }});
 assert.equal(result.bytes.length,body.length);
 assert.equal(result.filename,'Plague paper.pdf');
});

test('chooses the OA PMC record when Europe PMC also returns a non-OA PubMed duplicate',async()=>{
 const result=await enrichIdentifierResult({candidates:[{doi:'10.1002/advs.78124'}]},{fetchImpl:async()=>new Response(JSON.stringify({resultList:{result:[{id:'42875686',source:'MED',pmid:'42875686',doi:'10.1002/advs.78124',isOpenAccess:'N',hasPDF:'N'},{id:'PMC13668765',source:'PMC',pmcid:'PMC13668765',isOpenAccess:'Y',hasPDF:'Y',abstractText:'An OA abstract',fullTextUrlList:{fullTextUrl:[{availabilityCode:'F',documentStyle:'pdf',url:'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC13668765/pdf/'}]}}]}}),{headers:{'content-type':'application/json'}})});
 assert.equal(result.candidates[0].pmcid,'PMC13668765');
 assert.equal(result.candidates[0].pdfUrl,'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC13668765/pdf/');
 assert.equal(result.candidates[0].abstract,'An OA abstract');
});

test('uses the PMC cloud PDF when the PMC page itself is blocked',async()=>{
 const body=new Uint8Array([37,80,68,70,45,49,46,55,10]);
 const result=await downloadOpenAccessPdf({pmcid:'PMC13668765',doi:'10.1002/advs.78124',title:'Cloud paper'},{fetchImpl:async url=>{
  if(url.hostname==='www.ebi.ac.uk')return new Response(JSON.stringify({resultList:{result:[]}}),{headers:{'content-type':'application/json'}});
  if(url.hostname==='api.openalex.org')return new Response(JSON.stringify({results:[]}),{headers:{'content-type':'application/json'}});
  if(url.hostname==='api.crossref.org')return new Response(JSON.stringify({message:{}}),{headers:{'content-type':'application/json'}});
  if(url.hostname==='pmc-oa-opendata.s3.amazonaws.com'&&url.searchParams.get('list-type'))return new Response('<ListBucketResult><Contents><Key>PMC13668765.1/PMC13668765.1.pdf</Key></Contents></ListBucketResult>',{headers:{'content-type':'application/xml'}});
  if(url.hostname==='pmc-oa-opendata.s3.amazonaws.com')return new Response(body,{headers:{'content-type':'application/octet-stream'}});
  return new Response('blocked',{status:403});
 }});
 assert.equal(result.bytes.length,body.length);
 assert.equal(result.filename,'Cloud paper.pdf');
});

test('refuses a non-https or private open-access target',async()=>{
 const result=await downloadOpenAccessPdf({doi:'10.1234/x',title:'Paper'},{fetchImpl:async()=>new Response(JSON.stringify({results:[{best_oa_location:{pdf_url:'http://127.0.0.1/paper.pdf'}}]}),{headers:{'content-type':'application/json'}})});
 assert.equal(result,null);
});

test('Europe PMC formatting removal preserves scientific comparisons and variants',async()=>{
 const inputs=[
  ['<h4>Results</h4><p>p < 0.05 and c.2073A>G; x<y and y>z.</p>','Results p < 0.05 and c.2073A>G; x<y and y>z.'],
  ['<p class="abstract">p &lt; 0.05; c.2073A&gt;G; H<sub>2</sub>O</p>','p < 0.05; c.2073A>G; H 2 O'],
  ['<jats:p>5 < 10 and 12 > 8; &#x3c;value&#62;</jats:p>','5 < 10 and 12 > 8; <value>'],
  ['Plain <unknown> text and an unmatched < 0.1','Plain <unknown> text and an unmatched < 0.1']
 ];
 for(const [abstractText,expected] of inputs){const result=await enrichIdentifierResult({candidates:[{doi:'10.1234/test',abstract:''}]},{fetchImpl:async()=>Response.json({resultList:{result:[{doi:'10.1234/test',abstractText}]}})});assert.equal(result.candidates[0].abstract,expected)}
});
