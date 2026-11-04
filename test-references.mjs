import test from 'node:test';
import assert from 'node:assert/strict';
import {lookupReferences,lookupReferenceDetail} from './lib/references.mjs';

const json = data => new Response(JSON.stringify(data), {headers: {'content-type': 'application/json'}});

test('reads a PubMed reference list and OpenAlex article metrics',async()=>{
 const result=await lookupReferences({doi:'10.1000/x',pmid:'123',journal:'Fallback Journal'},{fetchImpl:async url=>{
  const href=String(url);
  if(href.includes('/MED/123/references'))return json({hitCount:2,referenceList:{reference:[{source:'MED',id:'9',title:'A cited paper',authorString:'Doe J, Roe R',journalAbbreviation:'J Test',pubYear:2020,volume:'1',pageInfo:'1-9'},{source:'MED',id:'10',title:'Another cited paper',authorString:'Smith A',journalAbbreviation:'J Test',pubYear:2021}]}});
  if(href.includes('api.openalex.org'))return json({results:[{cited_by_count:7,primary_location:{source:{display_name:'Journal of Tests',issn_l:'1234-5678'}},summary_stats:{'2yr_mean_citedness':3.25}}]});
  throw Error('unexpected '+href);
 }});
 assert.equal(result.source,'Europe PMC');
 assert.equal(result.total,2);
 assert.equal(result.references[0].title,'A cited paper');
 assert.equal(result.references[0].url,'https://pubmed.ncbi.nlm.nih.gov/9/');
 assert.equal(result.metrics.citedBy,7);
 assert.equal(result.metrics.journal.title,'Journal of Tests');
 assert.equal(result.metrics.twoYearMeanCitedness,3.25);
});

test('falls back to Crossref references when Europe PMC has no PubMed record',async()=>{
 const result=await lookupReferences({doi:'10.1234/x',journal:'Fallback Journal'},{fetchImpl:async url=>{
  const href=String(url);
  if(href.includes('/search?'))return json({resultList:{result:[]}});
  if(href.includes('api.crossref.org/works'))return json({message:{reference:[{key:'r1','article-title':'Crossref reference',author:'Doe J.',year:'2022','journal-title':'Journal',DOI:'10.1234/y'}]}});
  if(href.includes('api.openalex.org'))return json({results:[]});
  throw Error('unexpected '+href);
 }});
 assert.equal(result.source,'Crossref');
 assert.equal(result.references[0].title,'Crossref reference');
 assert.equal(result.references[0].url,'https://doi.org/10.1234/y');
});

test('reports a missing identifier without making a request',async()=>{
 const result=await lookupReferences({title:'No identifiers'},{fetchImpl:async()=>{throw Error('network should not run')}});
 assert.deepEqual(result.references,[]);
 assert.equal(result.reason,'缺少 DOI 或 PMID');
});

test('loads a reference abstract and citation count on demand',async()=>{
 const detail=await lookupReferenceDetail({pmid:'25234143',title:'Fallback title'},{fetchImpl:async url=>{
  assert.match(String(url),/EXT_ID%3A25234143/);
  return json({resultList:{result:[{title:'A cited paper',authorString:'Macauley MS',journalInfo:{journal:{title:'Nature Reviews Immunology'}},pubYear:2014,doi:'10.1038/nri3709',abstractText:'<p>An abstract.</p>',citedByCount:1120}]}});
 }});
 assert.equal(detail.title,'A cited paper');
 assert.equal(detail.abstract,'An abstract.');
 assert.equal(detail.citedBy,1120);
 assert.equal(detail.source,'Europe PMC');
});

test('references are sorted by citation count from batched Europe PMC queries',async()=>{
 const queries=[];
 const result=await lookupReferences({pmid:'123'},{fetchImpl:async url=>{
  const href=String(url);
  if(href.includes('/MED/123/references'))return json({hitCount:3,referenceList:{reference:[{source:'MED',id:'1',title:'Low'},{source:'MED',id:'2',title:'High'},{title:'By DOI',doi:'10.1/abc'},{title:'Unknown'}]}});
  if(href.includes('/search?')){const q=new URL(href).searchParams.get('query');queries.push(q);
   if(q.includes('EXT_ID:1'))return json({resultList:{result:[{pmid:'1',citedByCount:3},{pmid:'2',citedByCount:50}]}});
   if(q.includes('DOI:"10.1/abc"'))return json({resultList:{result:[{doi:'10.1/ABC',citedByCount:9}]}});}
  if(href.includes('api.openalex.org'))return json({results:[]});
  throw Error('unexpected '+href);
 }});
 assert.deepEqual(result.references.map(r=>[r.title,r.citedBy]),[['High',50],['By DOI',9],['Low',3],['Unknown',null]]);
 assert.ok(queries.some(q=>q==='(EXT_ID:1 OR EXT_ID:2) AND SRC:MED'));
});
