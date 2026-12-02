import test from 'node:test';
import assert from 'node:assert/strict';
import {downloadOpenAccessPdf,openAccessTargets,attachmentCandidate} from '../lib/open-access.mjs';
const pdf='%PDF-1.7\nfixture\n%%EOF';
const response=(body,type='application/pdf')=>new Response(body,{headers:{'content-type':type}});
const metadata=url=>String(url).includes('europepmc')?Response.json({resultList:{result:[]}}):String(url).includes('openalex')?Response.json({results:[]}):new Response('',{status:404});
test('existing PDF URL downloads without calling unavailable metadata services',async()=>{
 const calls=[];const result=await downloadOpenAccessPdf({doi:'10.1/example',pdfUrl:'https://papers.example/paper.pdf',title:'论文'},{fetchImpl:async url=>{calls.push(String(url));assert.equal(String(url),'https://papers.example/paper.pdf');return response(pdf)}});
 assert.equal(new TextDecoder().decode(result.bytes),pdf);assert.equal(result.filename,'论文.pdf');assert.equal(calls.length,1);
});
test('publisher landing page resolves encoded relative citation PDF and HTTPS redirect',async()=>{
 const calls=[];const result=await downloadOpenAccessPdf({pdfUrl:'https://papers.example/article/1'},{fetchImpl:async url=>{url=String(url);calls.push(url);if(url.endsWith('/1'))return response('<meta content="../files/paper.pdf?x=1&amp;y=2" name="citation_pdf_url">','text/html');if(url.includes('/files/'))return new Response(null,{status:302,headers:{location:'/download/paper.pdf'}});return response(pdf)}});
 assert.equal(new TextDecoder().decode(result.bytes),pdf);assert.deepEqual(calls,['https://papers.example/article/1','https://papers.example/files/paper.pdf?x=1&y=2','https://papers.example/download/paper.pdf']);
});
test('failed known PDF falls back to a newly discovered OpenAlex location even with a closed PMC metadata record',async()=>{
 const calls=[];const result=await downloadOpenAccessPdf({doi:'10.1/example',pdfUrl:'https://papers.example/old.pdf'},{fetchImpl:async url=>{
  url=String(url);calls.push(url);if(url.endsWith('old.pdf'))return new Response('',{status:404});
  if(url.includes('europepmc'))return Response.json({resultList:{result:[{doi:'10.1/example',isOpenAccess:'N',abstractText:'Abstract'}]}});
  if(url.includes('openalex'))return Response.json({results:[{best_oa_location:{pdf_url:'https://papers.example/new.pdf'}}]});
  if(url.endsWith('new.pdf'))return response(pdf);return new Response('',{status:404});
 }});assert.ok(result);assert.ok(calls.some(url=>url.includes('openalex')));
});
test('private hosts and unsafe redirects are never fetched',async()=>{
 const calls=[];await assert.rejects(()=>downloadOpenAccessPdf({pdfUrl:'https://papers.example/a.pdf'},{fetchImpl:async url=>{calls.push(String(url));return new Response(null,{status:302,headers:{location:'https://127.0.0.1/private'}})}}),/不安全/);
 assert.equal(calls.length,1);assert.equal(await downloadOpenAccessPdf({pdfUrl:'https://localhost/file.pdf'},{fetchImpl:async()=>{throw Error('must not fetch')}}),null);
});
test('HTML login pages and oversized bodies cannot be saved as PDF attachments',async()=>{
 await assert.rejects(()=>downloadOpenAccessPdf({pdfUrl:'https://papers.example/a.pdf'},{fetchImpl:async()=>response('<html>Sign in</html>','text/html')}),/未提供可下载/);
 await assert.rejects(()=>downloadOpenAccessPdf({pdfUrl:'https://papers.example/a.pdf'},{fetchImpl:async()=>new Response(pdf,{headers:{'content-length':String(21*1024*1024)}})}),/20 MB/);
});
test('an overall deadline covers stalled headers and body; external cancellation is preserved',async()=>{
 const never=()=>new Promise(()=>{});
 await assert.rejects(()=>downloadOpenAccessPdf({pdfUrl:'https://papers.example/a.pdf'},{fetchImpl:never,timeoutMs:25}),/超时/);
 await assert.rejects(()=>downloadOpenAccessPdf({pdfUrl:'https://papers.example/a.pdf'},{fetchImpl:async()=>new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('%PDF-'))}})),timeoutMs:25}),/超时/);
 const abort=new AbortController();abort.abort(Error('cancelled'));await assert.rejects(()=>downloadOpenAccessPdf({pdfUrl:'https://papers.example/a.pdf'},{fetchImpl:never,signal:abort.signal}),/cancelled/);
});
test('source check retains direct URL and saved identity wins over stale client identifiers',async()=>{
 const candidate=attachmentCandidate({title:'Saved',doi:'10.1/example'},{doi:'https://doi.org/10.1/EXAMPLE',pmcid:'PMC1',pdfUrl:'https://papers.example/a.pdf'});assert.equal(candidate.doi,'10.1/example');assert.equal(candidate.pmcid,'');assert.equal(candidate.pdfUrl,'https://papers.example/a.pdf');
 assert.throws(()=>attachmentCandidate({doi:'10.1/new'},{doi:'10.1/old'}),/已更新/);
 assert.throws(()=>attachmentCandidate({doi:''},{doi:'10.1/old'}),/已更新/);
 const result=await openAccessTargets(candidate,{fetchImpl:async url=>metadata(url)});assert.equal(result.targets[0],candidate.pdfUrl);
});
test('upstream network errors become actionable retryable errors instead of a generic API 500',async()=>{
 await assert.rejects(()=>downloadOpenAccessPdf({pdfUrl:'https://papers.example/a.pdf'},{fetchImpl:async()=>{throw Error('Network connection lost.')}}),error=>error.status===502&&/来源连接失败/.test(error.message));
});
test('download control targets the selected item before another library entry sharing its DOI',async()=>{
 const {readFile}=await import('node:fs/promises'),{runInNewContext}=await import('node:vm');const source=await readFile(new URL('../ui/app.js',import.meta.url),'utf8');const functions=source.slice(source.indexOf('function oaCandidate('),source.indexOf('function oaPdf('));
 const older={id:'older',doi:'10.1/same'},selected={id:'selected',doi:'10.1/same',pdfUrl:'https://papers.example/new.pdf'};
 const result=runInNewContext(functions+';({item:oaItem(candidate),candidate:oaCandidate(candidate)})',{state:{items:[older,selected]},candidate:{...selected}});assert.equal(result.item.id,'selected');assert.equal(result.candidate.pdfUrl,selected.pdfUrl);
});
test('research import retains PDF URL and identifiers for later downloads after reload',async()=>{
 const {importResearchCandidates}=await import('../lib/research-sessions.mjs'),{emptyState}=await import('../lib/pkm.mjs');
 const url='https://arxiv.org/pdf/1706.03762',session={id:'session',createdAt:new Date().toISOString(),plan:{},candidates:[{id:'paper',title:'Paper',source:'arXiv',arxiv:'1706.03762',url:'https://arxiv.org/abs/1706.03762',pdfUrl:url,type:'article'}]};
 const imported=importResearchCandidates(emptyState(),session,{confirmed:true,candidateIds:['paper'],typeConfirmations:{paper:'article'}}).state.items[0];assert.equal(imported.pdfUrl,url);assert.equal(attachmentCandidate(imported,{}).arxiv,'1706.03762');
});
test('parallel discovery keeps alternate OA locations when the preferred publisher blocks downloads',async()=>{
 const calls=[];const result=await downloadOpenAccessPdf({doi:'10.1/alternates'},{fetchImpl:async url=>{
  url=String(url);calls.push(url);if(url.includes('openalex'))return Response.json({results:[{best_oa_location:{pdf_url:'https://papers.example/blocked.pdf'},locations:[{is_oa:true,pdf_url:'https://repository.example/open.pdf'}]}]});
  if(url.endsWith('blocked.pdf'))return new Response('',{status:403});if(url.endsWith('open.pdf'))return response(pdf);return metadata(url);
 }});assert.equal(new TextDecoder().decode(result.bytes),pdf);assert.ok(calls.includes('https://repository.example/open.pdf'));
});
