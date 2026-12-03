export function researchSourceText(value){return String(value||'').replace(/<\/?[a-z][^>]*>/gi,' ').replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g,entity=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '})[entity]).replace(/\s+/g,' ').trim()}
export function researchCitationTargets(source,mention){
 if(!source||!mention||!Array.isArray(mention.contextIds)||!mention.contextIds.length)return [];
 const targets=[...new Set(mention.contextIds)].map(id=>source.researchPassages?.get(id));
 return targets.every(Boolean)?targets:[];
}
export function researchCitationMentions(text,mentions){
 const numbers=[...String(text||'').matchAll(/\[(\d+)\]/g)].map(match=>Number(match[1]));
 if(!Array.isArray(mentions)||mentions.length!==numbers.length||mentions.some((mention,i)=>!mention||mention.number!==numbers[i]||!Array.isArray(mention.contextIds)||!mention.contextIds.length||mention.contextIds.some(id=>typeof id!=='string'||!/^pqac-[A-Za-z0-9_-]{1,120}$/.test(id))))return [];
 return mentions;
}
