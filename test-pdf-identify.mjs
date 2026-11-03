import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDoi,pdfHints,crossrefMetadataURL,candidateFromWork,candidatesFromPayload,identifyPdf,titleSimilarity,rankCandidates} from './lib/pdf-identify.mjs';

test('normalizes DOI spellings and rejects malformed values',()=>{
 assert.equal(normalizeDoi('https://doi.org/10.1234/ABC.567'),'10.1234/abc.567');
 assert.equal(normalizeDoi('doi: 10.1000/XYZ-1;'),'10.1000/xyz-1');
 assert.equal(normalizeDoi('10.1234/abc.'),'10.1234/abc');
 assert.equal(normalizeDoi('not-a-doi'),'');
 assert.equal(normalizeDoi('10.12/x'),'');
});

test('PDF hints prefer embedded metadata title and the first DOI',()=>{
 const hints=pdfHints('[第 1 页]\nJournal header\nA Much Shorter Line\nhttps://doi.org/10.5555/Example.42\nSome body text.',{title:'Embedded Article Title'});
 assert.equal(hints.title,'Embedded Article Title');
 assert.equal(hints.doi,'10.5555/example.42');
 assert.equal(hints.query,'10.5555/example.42');
});

test('PDF hints fall back to the longest plausible first-page line',()=>{
 const hints=pdfHints('[第 1 页]\nReceived 1 January 2026\nA Detailed Study of Something Important\nAbstract\nThis paragraph is long but not a title candidate.',{title:'Microsoft Word - manuscript.doc'});
 assert.equal(hints.doi,'');
 assert.equal(hints.title,'A Detailed Study of Something Important');
 assert.equal(hints.query,'A Detailed Study of Something Important');
});

test('Crossref query URL carries the bounded bibliographic request',()=>{
 const url=crossrefMetadataURL('A Title & More',5);
 assert.equal(url.origin,'https://api.crossref.org');
 assert.equal(url.pathname,'/works');
 assert.equal(url.searchParams.get('query.bibliographic'),'A Title & More');
 assert.equal(url.searchParams.get('rows'),'5');
 assert.equal(url.searchParams.get('filter'),null);
 const doiURL=crossrefMetadataURL('',5,'10.1234/abc');
 assert.equal(doiURL.searchParams.get('filter'),'doi:10.1234/abc');
 assert.equal(doiURL.searchParams.get('query.bibliographic'),null);
});

test('maps Crossref works to explicit candidate fields and strips markup',()=>{
 const candidate=candidateFromWork({DOI:'10.1234/ABC',title:['A Title'],author:[{given:'Ada',family:'Lovelace'},{given:'Grace',family:'Hopper'}],'container-title':['Journal of Tests'],published:{'date-parts':[[2026,2,3]]},type:'journal-article',URL:'https://example.test/work',abstract:'<jats:p>An &amp; abstract.</jats:p>'});
 assert.deepEqual(candidate,{title:'A Title',authors:'Ada Lovelace; Grace Hopper',journal:'Journal of Tests',date:'2026-02-03',type:'journal-article',doi:'10.1234/abc',url:'https://doi.org/10.1234/abc',abstract:'An & abstract.'});
 assert.equal(candidateFromWork({title:['']}),null);
});

test('accepts only a Crossref items payload and caps candidates',()=>{
 const items=Array.from({length:7},(_,i)=>({DOI:'10.1234/'+i,title:['Title Number '+i]}));
 const candidates=candidatesFromPayload({message:{items}});
 assert.equal(candidates.length,5);
 assert.equal(candidates[0].doi,'10.1234/0');
 assert.throws(()=>candidatesFromPayload({message:{}}),/Crossref 响应格式无效/);
});

test('title matching rejects unrelated records and accepts exact or contained titles',()=>{
 assert.equal(titleSimilarity('Nanometre-scale thermometry in a living cell','Nanometre-scale thermometry in a living cell'),1);
 assert.ok(titleSimilarity('Nanometre-scale thermometry in a','Nanometre-scale thermometry in a living cell')>=.9);
 assert.ok(titleSimilarity('A Test Title About Porous Materials','Endokrine Tumoren des Gastrointestinaltraktes')<.3);
 const ranked=rankCandidates('Nanometre-scale thermometry in a',[{title:'Nanometre-scale thermometry in a living cell',doi:'10.1038/nature12373'},{title:'Endokrine Tumoren des Gastrointestinaltraktes',doi:'10.1007/s00761-004-0782-4'}]);
 assert.equal(ranked.length,1);assert.equal(ranked[0].doi,'10.1038/nature12373');assert.equal(ranked[0].match.kind,'title');assert.ok(ranked[0].match.score>=.9);
});

test('identifyPdf extracts hints and performs one bounded lookup',async()=>{
 const queries=[];
 const result=await identifyPdf({db:{},bytes:new Uint8Array(),extract:async()=>({text:'[第 1 页]\nhttps://doi.org/10.1234/ABC',info:{title:''}}),lookup:async(_db,query,doi)=>{queries.push([query,doi]);return {candidates:[{title:'Candidate',doi:'10.1234/abc',match:{kind:'doi',score:1}}],confidence:'doi',reason:''}}});
 assert.deepEqual(queries,[['10.1234/abc','10.1234/abc']]);
 assert.equal(result.hints.doi,'10.1234/abc');
 assert.equal(result.confidence,'doi');
 assert.equal(result.candidates.length,1);
 await assert.rejects(identifyPdf({db:{},bytes:new Uint8Array(),extract:async()=>({text:'',info:{}}),lookup:async()=>{throw Error('must not call')}}),/没有可检索/);
});