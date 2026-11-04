import test from 'node:test';
import assert from 'node:assert/strict';
import {findJournalRank} from './lib/journal-rank.mjs';

const cas = 'Journal,年份,ISSN/EISSN,Review,OA Journal Index（OAJ）,Open Access,Web of Science,标注,大类,大类分区,Top,小类1,小类1分区\nTest Journal,2025,1234-5678/8765-4321,否,否,否,SCIE,,医学,2 [10/100],是,ONCOLOGY,2 [10/100]\n';
const jcr = 'Journal,ISSN,EISSN,Web of Science,IF(2025),Category_1,IF Quartile(2025)_1\nTest Journal,1234-5678,8765-4321,SCIE,12.5,ONCOLOGY,Q1\n';

test('joins CAS partition and JCR IF by ISSN',async()=>{
 const rank=await findJournalRank(['1234-5678'],'Test Journal',{fetchImpl:async url=>{
  const href=String(url);
  if(href.includes('FQBJCR'))return new Response(cas,{headers:{'content-type':'text/csv'}});
  if(href.includes('JCR2025'))return new Response(jcr,{headers:{'content-type':'text/csv'}});
  throw Error('unexpected '+href);
 }});
 assert.equal(rank.cas.tier,2);
 assert.equal(rank.cas.top,true);
 assert.equal(rank.cas.major,'医学');
 assert.equal(rank.jcr.impactFactor,12.5);
 assert.equal(rank.jcr.quartile,'Q1');
 assert.equal(rank.source,'ShowJCR mirrors');
});

test('falls back to a normalized journal title when ISSN is absent',async()=>{
 const rank=await findJournalRank([],'test-journal',{fetchImpl:async url=>{
  const href=String(url);
  if(href.includes('FQBJCR'))return new Response(cas,{headers:{'content-type':'text/csv'}});
  if(href.includes('JCR2025'))return new Response(jcr,{headers:{'content-type':'text/csv'}});
  throw Error('unexpected '+href);
 }});
 assert.equal(rank.cas.tier,2);
 assert.equal(rank.jcr.impactFactor,12.5);
});
