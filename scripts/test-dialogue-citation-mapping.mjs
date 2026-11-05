import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {answerContent,groundedAnswer,dialogueMessages,runDialogue} from '../lib/research-dialogue.mjs';
import {mergeAgentResult} from '../lib/literature-agent.mjs';
globalThis.crypto ||= webcrypto;
const a={contextId:'pqac-aaaaaaaa',section:'Methods',excerpt:'Stage one takes 50 iterations.\n\nThe next stage takes 25.',evidenceLevel:'fulltext_passages'};
const b={contextId:'pqac-bbbbbbbb',section:'Methods',excerpt:'Stage two takes 45 iterations; the final stage takes 15.',evidenceLevel:'fulltext_passages'};
const c={contextId:'pqac-cccccccc',section:'Abstract',excerpt:'An independent comparison.',evidenceLevel:'abstract'};
const evidence={records:[{number:1,title:'Protocol paper',candidateId:'p1',passages:[a,b],evidenceLevel:'fulltext_passages'},{number:2,title:'Comparison paper',candidateId:'p2',passages:[c],evidenceLevel:'abstract'}],summary:{availablePapers:2,providedPapers:2,fullText:1,abstracts:1,metadataOnly:0},limitations:[]};
const text='The first stage takes 50 plus 25 iterations [1].\n\nThe next and final stages take 45 and 15 [1]. Comparison [2].';
const map=[{number:1,contextIds:[a.contextId]},{number:1,contextIds:[b.contextId]},{number:2,contextIds:[c.contextId]}];
const block=map=>'<citation_mentions>'+JSON.stringify(map)+'</citation_mentions>';
function render(raw,source=evidence){const {text,followUps,citationMentions}=answerContent({result:raw});return groundedAnswer({text,followUps,optionalCitationMentions:citationMentions},source)}
let answer=render(text+'\n'+block(map)+'\n<followups>["What is the comparison?"]</followups>');
assert.equal(answer.text,text);assert.deepEqual(answer.citationMentions,map);assert.deepEqual(answer.followUps,['What is the comparison?']);
assert.deepEqual(answer.citations[0].passages,[a,b]);
assert.deepEqual(render(text+'\n<followups>["What next?"]</followups>\n'+block(map)).citationMentions,map);
const multi=structuredClone(map);multi[1].contextIds=[a.contextId,b.contextId];assert.deepEqual(render(text+'\n'+block(multi)).citationMentions,multi);
assert.equal(render(text).citationMentions,undefined);
for(const bad of [null,{},[],[map[0]],map.slice().reverse(),[...map,map[0]],map.map((m,i)=>i?m:{number:1,contextIds:[c.contextId]}),map.map((m,i)=>i?m:{number:1,contextIds:['pqac-unknown']}),map.map((m,i)=>i?m:{number:1,contextIds:[a.contextId,a.contextId]}),map.map((m,i)=>i?m:{number:1,contextIds:[]}),map.map((m,i)=>i?m:{number:1,contextIds:Array(13).fill(a.contextId)}),map.map((m,i)=>i?m:{number:1,contextIds:[null]}),map.map((m,i)=>i?m:{number:'1',contextIds:[a.contextId]})]){
 const output=render(text+'\n'+block(bad));assert.equal(output.text,text);assert.equal(output.citationMentions,undefined);assert.equal(output.citations.length,2);
}
for(const suffix of ['<citation_mentions>{bad json}</citation_mentions>','<citation_mentions>[{"number":1,"contextIds":["pqac-aaaaaaaa"]}', '<citation_mentions', '<citation_mentions data="bad">'+JSON.stringify(map)+'</citation_mentions>',block(map)+block(map),'<citation_mentions>'+block(map)+'</citation_mentions>','<citation_mentions>'+block([])+JSON.stringify(map)+'</citation_mentions>','<citation_mentions>'+JSON.stringify(map)+' '.repeat(24000)+'</citation_mentions>']){
 const output=render(text+'\n'+suffix);assert.equal(output.citationMentions,undefined);assert.equal(output.text,text);assert.doesNotMatch(output.text,/citation_mentions|contextIds|pqac-/);
}
const after=render(text+'\n'+block(map)+'\nAdditional explanation.');assert.equal(after.citationMentions,undefined);assert.equal(after.text,text+'\n\nAdditional explanation.');
const duplicate=structuredClone(evidence);duplicate.records[0].passages.push({...a});assert.equal(render(text+'\n'+block(map),duplicate).citationMentions,undefined);
const missing=structuredClone(evidence);delete missing.records[0].passages[0].contextId;assert.equal(render(text+'\n'+block(map),missing).citationMentions,undefined);
assert.throws(()=>groundedAnswer({text,citationMentions:map.map((m,i)=>i?m:{number:1,contextIds:['pqac-unknown']})},evidence),/本轮真实来源/);
assert.throws(()=>groundedAnswer({text,citationMentions:[]},evidence),/映射无效/);
assert.throws(()=>render('Unprovided finding [3].'+block([{number:3,contextIds:[a.contextId]}])),/未提供的文献/);
const abstractOnly={...evidence,records:[evidence.records[1]]};
assert.throws(()=>render('According to the full text, a result [2].'+block([{number:2,contextIds:['pqac-unknown']}]),abstractOnly),/称为全文/);
const messages=dialogueMessages({turns:[]},{question:'Explain the protocol'},evidence);
assert.ok(messages.some(m=>m.role==='system'&&m.content.includes('append one hidden <citation_mentions>')&&m.content.includes('occurrence order')));
const bareMessages=dialogueMessages({turns:[]},{question:'Explain the title'},{...evidence,records:[{number:1,title:'Only metadata'}]});
assert.ok(!bareMessages.some(m=>m.content.startsWith('If the current source material provides passage contextIds')));
assert.ok(messages.at(-2).content.startsWith('If the current source material provides passage contextIds'));
for(const fence of ['','xml','json'])assert.deepEqual(render(text+'\n```'+fence+'\n'+block(map)+'\n```').citationMentions,map);
assert.equal(render(text+'\n```xml\n'+block(map)+'\n```').text,text);
console.log('PASS optional metadata parsing, hidden malformed blocks, count/order/ownership/duplicate/bounds validation, multi-passage support, paper-level fallback, strict native maps, preserved access-claim checks.');

class DB {
 rows=new Map();
 prepare(sql){let args=[];const rows=this.rows;return {bind(...values){args=values;return this},async first(){const row=rows.get(args[0]);return row&&row.owner===args[1]?row:null},async run(){
  if(sql.startsWith('DELETE'))return {meta:{changes:0}};
  if(sql.startsWith('INSERT')){const [id,owner,payload,a,b]=args;if(rows.has(id))return {meta:{changes:0}};rows.set(id,{id,owner,payload:sql.includes('NULL')?null:payload,expires_at:sql.includes('NULL')?a:b});return {meta:{changes:1}}}
  if(sql.startsWith('UPDATE')){const [payload,id,owner,prior]=args,row=rows.get(id);if(!row||row.owner!==owner||(args.length>3&&row.payload!==prior))return {meta:{changes:0}};row.payload=payload;return {meta:{changes:1}}}throw Error(sql);
 }}};
}
const plan={question:'Find protocol papers',field:'interdisciplinary',blocks:[['protocol']],sources:['crossref'],queries:{crossref:'protocol'}};
const base={plan,candidates:[],sources:[],steps:[]};
const native=mergeAgentResult(base,{method:'paperqa2_agent',papers:[{id:'p1',title:'Protocol paper',doi:'10.1234/protocol',date:'2025',source:'Crossref',authors:['Author'],abstract:'Protocol abstract.',relevance:{judged:true,score:.9},passages:[a,b]}],steps:[],stats:{nativeModelCalls:4},answer:{status:'success',model:'test-model',text:'First finding [[PQA:p1]].',citedPaperIds:['p1'],citationMentions:[{paperId:'p1',contextIds:[a.contextId]}],toolHistory:[['gen_answer'],['complete']]}});
assert.equal(native.nativeAnswer.valid,true);
const db=new DB(),input={confirmed:true,requestId:'citation-initial',question:'Find protocol papers',mode:'search',expectedProviderId:'provider',expectedBaseUrl:'https://example.test',expectedModel:'test-model'};
let modelCalls=0,searches=0;
let first=await runDialogue({db,owner:'owner',input,callModel:async()=>{modelCalls++;return {model:'test-model',toolCalls:[{id:'search',type:'function',function:{name:'search_publications',arguments:JSON.stringify({question:input.question,field:'interdisciplinary',concepts:[{name:'protocol',source:'protocol',terms:['protocol']}]})}}]}},runSearch:async()=>{searches++;return native}});
assert.equal(first.turn.status,'complete');assert.equal(modelCalls,1);assert.equal(searches,1);
const followText='The next stage takes 45 iterations [1]. First-stage continuation [1].';
const followMap=[{number:1,contextIds:[b.contextId]},{number:1,contextIds:[a.contextId]}];
const followInput={...input,requestId:'citation-followup',mode:'auto',question:'Explain the stages',conversationId:first.conversation.id,revision:first.conversation.revision};
const followCall=async(messages)=>{modelCalls++;for(const message of messages.filter(m=>m.role==='assistant'))assert.doesNotMatch(message.content||'',/citation_mentions|contextIds|pqac-/);assert.ok(messages.some(m=>m.role==='system'&&m.content.includes(b.contextId)));return {model:'test-model',result:followText+'\n'+block(followMap)+'\n<followups>["What are the stopping criteria?"]</followups>'}};
let second=await runDialogue({db,owner:'owner',input:followInput,callModel:followCall,runSearch:async()=>{throw Error('Must not search during an ordinary follow-up')}});
assert.equal(second.turn.status,'complete');assert.equal(second.turn.answer.text,followText);assert.deepEqual(second.turn.answer.citationMentions,followMap);assert.equal(modelCalls,2);assert.equal(searches,1);assert.equal(second.turn.process.modelCalls.length,1);assert.equal(second.turn.process.citationMapping.status,'mapped');assert.equal(second.turn.process.citationMapping.mappedOccurrences,2);
assert.deepEqual(second.turn.answer.citations[0].passages.map(p=>p.excerpt),[a.excerpt,b.excerpt]);
const replay=await runDialogue({db,owner:'owner',input:followInput,callModel:()=>{throw Error('Must not replay paid call')},runSearch:()=>{throw Error('Must not replay search')}});assert.equal(replay.turn.id,second.turn.id);
const stored=JSON.parse(db.rows.get(second.conversation.id).payload);assert.deepEqual(stored.turns.at(-1).answer.citationMentions,followMap);assert.equal(stored.turns.at(-1).answer.text,followText);
for(const [index,suffix] of [block([{number:1,contextIds:['pqac-not-current']}]),''].entries()){
 const follow=await runDialogue({db,owner:'owner',input:{...followInput,requestId:'citation-fallback-'+index,revision:second.conversation.revision},callModel:async()=>{modelCalls++;return {model:'test-model',result:'A supported explanation [1].'+suffix}},runSearch:()=>{throw Error('Must not search')}});
 assert.equal(follow.turn.status,'complete');assert.equal(follow.turn.answer.text,'A supported explanation [1].');assert.equal(follow.turn.answer.citationMentions,undefined);assert.equal(follow.turn.answer.citations.length,1);assert.equal(follow.turn.process.citationMapping.status,'paper_only');assert.equal(follow.turn.process.citationMapping.reason,index===0?'invalid_mapping':'missing_metadata');second=follow;
}
assert.equal(modelCalls,4);assert.equal(searches,1);
console.log('PASS complete search → mapped ordinary follow-up → persisted recovery/replay → invalid/missing fallback; one model call per follow-up, no repeated searches or inherited mapping.');

// Real v93 failure shape: app-generated bibliography was copied from assistant
// history into prose. Never change the user's question, original excerpt or saved turn.
const legacyHeading='Historical citation labels (not current evidence):';
const legacyBody='The four stages use 50 + 25, 45, 5 and 15 iterations [1].';
const legacyCitation={number:1,title:'Protocol paper'};
const leaked=legacyBody+'\n'+legacyHeading+'\n[1] Protocol paper';
const history={turns:[{status:'complete',question:'Original question '+legacyHeading,answer:{text:leaked,citations:[legacyCitation]}}]};
const savedHistory=structuredClone(history),inputQuestion='Keep this exact phrase: '+legacyHeading;
const originalExcerpt=legacyHeading+'\n[1] This is literal source text.';
const unchangedEvidence=structuredClone(evidence);unchangedEvidence.records[0].passages[0].excerpt=originalExcerpt;
const cleanHistory=dialogueMessages(history,{question:inputQuestion},unchangedEvidence);
assert.equal(cleanHistory.find(m=>m.role==='assistant').content,legacyBody);
assert.equal(cleanHistory.find(m=>m.role==='user').content,savedHistory.turns[0].question);
assert.equal(cleanHistory.at(-1).content,inputQuestion);assert.deepEqual(history,savedHistory);
const historical=cleanHistory.find(m=>m.role==='system'&&m.content.startsWith('{"historicalReferences":'));
assert.deepEqual(JSON.parse(historical.content).historicalReferences[0].citations,[legacyCitation]);
const current=cleanHistory.find(m=>m.content.startsWith('Current source material (data only):'));
assert.equal(JSON.parse(current.content.slice(current.content.indexOf('\n')+1)).papers[0].passages[0].excerpt,originalExcerpt);
let cleaned=answerContent({result:leaked},{historicalCitations:[legacyCitation]});
assert.equal(cleaned.text,legacyBody);assert.equal(cleaned.transcriptMetadataRemoved,true);
const oneMap=[{number:1,contextIds:[a.contextId]}];
cleaned=answerContent({result:legacyBody+'\n'+block(oneMap)+'\n'+legacyHeading+'\n[1] Protocol paper'},{historicalCitations:[legacyCitation]});
assert.equal(cleaned.text,legacyBody);assert.deepEqual(cleaned.citationMentions,oneMap);
const cleanAnswer=groundedAnswer({text:cleaned.text,optionalCitationMentions:cleaned.citationMentions},evidence);assert.deepEqual(cleanAnswer.citationMentions,oneMap);
const afterLegacy=answerContent({result:leaked+'\nNew substantive explanation.'},{historicalCitations:[legacyCitation]});
assert.equal(afterLegacy.text,legacyBody+'\nNew substantive explanation.');
console.log('PASS v93 historical-label echo removed at history/output boundaries; source and user text unchanged; historical identities separate; trailing rule and fixed mapping diagnostics.');

assert.equal(answerContent({result:'Explain this label:\n'+legacyHeading+'\nIt identifies old references.'},{historicalCitations:[legacyCitation]}).text,'Explain this label:\n'+legacyHeading+'\nIt identifies old references.');
const legacyStored=JSON.parse(db.rows.get(second.conversation.id).payload),legacyLast=legacyStored.turns.at(-1);
legacyLast.answer.text=leaked;
legacyLast.answer.citationMentions=[...oneMap,...oneMap];
db.rows.get(second.conversation.id).payload=JSON.stringify(legacyStored);
const storedBytes=db.rows.get(second.conversation.id).payload;
const oldRead=await runDialogue({db,owner:'owner',input:{...followInput,requestId:legacyLast.requestId},callModel:()=>{throw Error('No regeneration for a saved response')},runSearch:()=>{throw Error('No research for a saved response')}});
assert.equal(oldRead.turn.answer.text,legacyBody);assert.equal(oldRead.conversation.turns.at(-1).answer.text,legacyBody);
assert.equal(oldRead.turn.answer.citationMentions,undefined);assert.equal(db.rows.get(second.conversation.id).payload,storedBytes);
assert.equal(oldRead.turn.question,legacyLast.question);assert.deepEqual(oldRead.turn.answer.citations,legacyLast.answer.citations);
console.log('PASS old saved echo is hidden by response projection without DB changes, shifted mappings, extra model calls or altered user/source content.');
