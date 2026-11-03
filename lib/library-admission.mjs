import {discoveryState,candidateKey} from './discovery.mjs';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
export function admitCandidates(state,ids,now){
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)fail('请选择 1–100 条候选文献');
 const candidates=discoveryState(state).candidates,map=new Map(candidates.map(c=>[c.id,c]));
 if(ids.some(id=>!map.has(id)))fail('候选文献已变化，请刷新后重新选择',409);
 // Preflight the whole selection before any mutation; index labels alone do not prove publisher article type.
 for(const id of ids){const c=map.get(id);if(c.typePolicy==='article_review'&&!(c.typeConfirmation?.source==='user'&&['article','review'].includes(c.typeConfirmation.type)))fail('请先确认所选文献属于 Article 或 Review',409)}
 let added=0,skipped=0;
 for(const id of ids){const c=map.get(id);
  if(state.items.some(i=>candidateKey(i)===candidateKey(c))){skipped++;continue;}
  const metadata=Object.fromEntries(['title','authors','date','type','doi','url','abstract'].map(k=>[k,c[k]||'']));
  metadata.journal=c.journal||'';metadata.issns=[...(c.issns||[])];
  state.items.push({id:crypto.randomUUID(),...metadata,note:'',tags:[],collectionIds:[],links:[],version:'',versions:[],attachments:[],metadataOverrides:[],ai:{status:'not_connected'},aiHistory:[],provenance:{source:'Crossref',retrievedAt:c.retrievedAt,subscriptionId:c.subscriptionId,metadata:{...metadata},...Object.fromEntries(['typePolicy','evidence','abstractSource','typeConfirmation'].filter(k=>c[k]!==undefined).map(k=>[k,structuredClone(c[k])])),admittedAt:now}});
  added++;

 }
 const selected=new Set(ids);state.discovery={candidates:candidates.filter(c=>!selected.has(c.id))};
 return {added,skipped};
}

export function dismissCandidates(state,ids){
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length)fail('请选择 1–100 条候选文献');
 const candidates=discoveryState(state).candidates;
 if(ids.some(id=>!candidates.some(c=>c.id===id)))fail('候选文献已变化，请刷新',409);
 const selected=new Set(ids);state.discovery={candidates:candidates.filter(c=>!selected.has(c.id))};return {dismissed:ids.length};
}
