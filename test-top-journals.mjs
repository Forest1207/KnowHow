import test from 'node:test';
import assert from 'node:assert/strict';
import {latestTopJournalArticles} from './lib/top-journals.mjs';

const json = data => new Response(JSON.stringify(data), {headers: {'content-type': 'application/json'}});

test('fetches a field of journals and deduplicates by DOI',async()=>{
 const calls=[];
 const result=await latestTopJournalArticles('bioinformatics',{days:30,rows:2,pauseMs:0,fetchImpl:async url=>{
  calls.push(String(url));
  const issn=new URL(url).searchParams.get('filter').split(',')[0].slice(5);
  return json({message:{items:[{DOI:'10.1000/shared',title:['Shared paper'],author:[{given:'Ada',family:'Lovelace'}],published:{'date-parts':[[2026,10,30]]},'container-title':['Journal']},{DOI:'10.1000/'+issn,title:['Paper '+issn],published:{'date-parts':[[2026,10,29]]}}]}});
 }});
 assert.equal(result.field,'bioinformatics');
 assert.equal(result.count,11); // ten unique ISSN DOIs plus one shared DOI
 assert.equal(result.items[0].date,'2026-10-30');
 assert.equal(result.items[0].authors,'Ada Lovelace');
 assert.ok(calls.every(url=>url.includes('filter=issn%3A')));
});

test('rejects an unknown field before requesting Crossref',async()=>{
 await assert.rejects(latestTopJournalArticles('unknown',{fetchImpl:async()=>{throw Error('network should not run')}}),error=>error.status===400&&/未知领域/.test(error.message));
});

test('clamps days and rows and tolerates a journal failure',async()=>{
 let calls=0;
 const result=await latestTopJournalArticles('cns',{days:999,rows:999,pauseMs:0,fetchImpl:async url=>{
  calls++;
  if(calls===1)throw Error('blocked');
  return json({message:{items:[{DOI:'10.1000/ok',title:['OK'],published:{'date-parts':[[2026,11,1]]}}]}});
 }});
 assert.equal(result.days,90);
 assert.ok(calls>=3);
 assert.equal(result.count,1);
 assert.equal(result.warnings.length,1);
});
