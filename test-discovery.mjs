import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,validate} from './lib/pkm.mjs';
import {stageCandidates,CANDIDATE_LIMIT,CANDIDATE_BYTE_LIMIT} from './lib/discovery.mjs';
import {admitCandidates,dismissCandidates} from './lib/library-admission.mjs';
const now='2026-10-15T12:00:00Z';
const sub={id:'sub',query:'AI OR protein',fromDate:'2026-01-01'};
const work=(n,extra={})=>({DOI:'10.1234/'+n,title:['AI protein research '+n],abstract:'Protein AI evidence',published:{'date-parts':[[2026,2,1]]},type:'journal-article',...extra});
test('screening is evidence not rejection; author-only and substring AI do not count',()=>{
 const state=emptyState();const result=stageCandidates(state,[work(1),work(2,{title:['Training systems'],abstract:'',author:[{given:'Ai',family:'Li'}]}),work(3,{DOI:undefined,type:'posted-content',published:{'date-parts':[[2026]]}})],sub,now);
 assert.equal(result.added,3);assert.equal(state.items.length,0);assert.equal(state.discovery.candidates[0].screening.status,'match');assert.deepEqual(state.discovery.candidates[1].relevance.matchedTerms,[]);assert.equal(state.discovery.candidates[2].screening.status,'review');assert.equal(validate(state).discovery.candidates.length,3);
 const result2=admitCandidates(state,[state.discovery.candidates[2].id],now);assert.equal(result2.added,1);assert.equal(state.items[0].doi,'');assert.equal(validate(state).items.length,1);
});
test('DOI normalization dedupes; imported manual fields remain unchanged',()=>{
 const state=emptyState();stageCandidates(state,[work(1),work(1,{DOI:'https://doi.org/10.1234/1'})],sub,now);assert.equal(state.discovery.candidates.length,1);
 const id=state.discovery.candidates[0].id;admitCandidates(state,[id],now);state.items[0].title='My careful manual title';state.items[0].metadataOverrides=['title'];const before=structuredClone(state.items);stageCandidates(state,[work(1)],sub,now);assert.deepEqual(state.items,before);assert.equal(state.discovery.candidates.length,0);
});
test('count and byte bounds fail atomically without evicting earlier candidates',()=>{
 const state=emptyState();stageCandidates(state,Array.from({length:CANDIDATE_LIMIT},(_,i)=>work(i)),sub,now);const before=structuredClone(state.discovery);assert.throws(()=>stageCandidates(state,[work(999)],sub,now),e=>e.status===409);assert.deepEqual(state.discovery,before);
 const large=emptyState();assert.throws(()=>stageCandidates(large,Array.from({length:400},(_,i)=>work(i,{abstract:'x'.repeat(6000)})),sub,now),e=>e.status===409);assert.equal(large.discovery.candidates.length,0);assert.equal(CANDIDATE_BYTE_LIMIT,2097152);
});
test('workspace aggregate budget reserves checkpoint space and preserves queue on overflow',()=>{const state=emptyState();state.extra='x'.repeat(6*1024*1024-64000);assert.throws(()=>stageCandidates(state,[work(1)],sub,now),e=>e.status===409);assert.equal(state.discovery.candidates.length,0)});
test('dismiss requires an exact selected candidate set',()=>{const state=emptyState();stageCandidates(state,[work(1),work(2)],sub,now);assert.throws(()=>dismissCandidates(state,['foreign']),e=>e.status===409);assert.equal(state.discovery.candidates.length,2);assert.equal(dismissCandidates(state,[state.discovery.candidates[0].id]).dismissed,1)});

test('journal metadata survives staging and selected admission; journal-only has no missing-keyword warning',()=>{
 const state=emptyState();const journalSub={...sub,query:'',journalIssn:'0028-0836',untilDate:'2026-02-01'};
 stageCandidates(state,[work(11,{'container-title':['Nature'],ISSN:['0028-0836','1476-4687','bad']})],journalSub,now);
 const c=state.discovery.candidates[0];assert.equal(c.journal,'Nature');assert.deepEqual(c.issns,['0028-0836','1476-4687']);assert.equal(c.screening.status,'match');
 admitCandidates(state,[c.id],now);const item=validate(state).items[0];assert.equal(item.journal,'Nature');assert.deepEqual(item.provenance.metadata.issns,c.issns);
});
test('journal mismatch and explicit end are surfaced; subscription options validate without breaking legacy',()=>{
 const state=emptyState();stageCandidates(state,[work(12,{ISSN:['1476-4687']})],{...sub,journalIssn:'0028-0836',untilDate:'2026-01-30'},now);
 assert.ok(state.discovery.candidates[0].screening.reasons.includes('发表日期超出检索范围'));assert.ok(state.discovery.candidates[0].screening.reasons.includes('期刊 ISSN 待核实'));
 const config={id:'s',name:'Nature',query:'',journalIssn:'00280836',fromDate:'2026-01-01',untilDate:'2026-01-02',typePolicy:'article_review',cadence:'daily',enabled:false};state.subscriptions=[config];assert.equal(validate(state).subscriptions[0].journalIssn,'0028-0836');
 for(const change of [{journalIssn:'bad'},{untilDate:'2025-01-01'},{typePolicy:'bad'},{journalIssn:undefined}]){state.subscriptions=[{...config,...change}];assert.throws(()=>validate(state));}
});

test('strict admission requires explicit manual type confirmation even with positive indexed evidence, and is atomic',()=>{
 const state=emptyState();stageCandidates(state,[work(20),work(21)],{...sub,typePolicy:'article_review'},now);
 const [a,b]=state.discovery.candidates;a.typeConfirmation={type:'article',source:'user',confirmedAt:now};b.evidence={version:'literature-evidence-v1',checkedAt:now,status:'verified_review',sources:[{source:'PubMed',status:'matched',publicationTypes:['Review'],id:'123',doi:b.doi}]};
 const before=structuredClone(state);assert.throws(()=>admitCandidates(state,[a.id,b.id],now),e=>e.status===409);assert.deepEqual(state,before);
 b.typeConfirmation={type:'review',source:'user',confirmedAt:now};b.abstractSource={source:'PubMed',id:'123',checkedAt:now};assert.equal(admitCandidates(state,[a.id,b.id],now).added,2);
 const saved=validate(state);assert.equal(saved.items[1].provenance.typeConfirmation.type,'review');assert.equal(saved.items[1].provenance.evidence.status,'verified_review');assert.equal(saved.items[1].provenance.abstractSource.source,'PubMed');
});
test('evidence schema rejects oversized/invalid source snapshots and manual confirmation',()=>{
 const base=emptyState();stageCandidates(base,[work(22)],sub,now);
 for(const patch of [{typeConfirmation:{type:'editorial',source:'user',confirmedAt:now}},{abstractSource:{source:'fake',id:'1',checkedAt:now}},{evidence:{version:'literature-evidence-v1',checkedAt:now,status:'unknown',sources:[{source:'PubMed',status:'matched',publicationTypes:['x'.repeat(201)]}]}}]){const state=structuredClone(base);Object.assign(state.discovery.candidates[0],patch);assert.throws(()=>validate(state));}
});
