import {researchCitationTargets} from './citation-model.mjs';
import {createCitationComponents} from './Citations.jsx';
export function createCitationView(host){
const components=createCitationComponents(host);
function researchOpenCitation(source,mention,origin){
 if(!components.current(source)||!components.current(origin?.closest('.research-answer-text'))||source.closest('.research-turn')!==origin.closest('.research-turn'))return;
 const scope=source.closest('.research-turn')||source;
 scope.querySelectorAll('.research-evidence-passage.is-current').forEach(node=>node.classList.remove('is-current'));
 scope.querySelectorAll('.research-evidence').forEach(node=>{if(node.researchMappingNote)node.researchMappingNote.textContent=node.researchDefaultMappingNote;if(node.researchReturnButton)node.researchReturnButton.hidden=true});
 source.open=true;source.closest('.research-answer-sources')?.setAttribute('open','');
 const targets=researchCitationTargets(source,mention);
 targets.forEach(target=>{target.open=true;target.classList.add('is-current')});
 source.researchMappingNote.textContent=targets.length?'引用原文':'文献来源';
 source.researchCitationOrigin=origin;source.researchReturnButton.hidden=false;
 const target=targets[0]||source,behavior=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
 target.scrollIntoView({behavior,block:'center'});target.querySelector('summary')?.focus({preventScroll:true});
}
function researchAnswerBody(text,evidence,citationMentions=[]){
 const body=host.el('div','research-answer-text');
 for(const source of evidence.values()){source.researchDefaultMappingNote='';source.researchMappingNote.textContent=''}
 components.answer(body,{text,evidence,citationMentions,open:researchOpenCitation});return body;
}
function researchCitation(citation,terms=[]){
 const detail=host.el('details','research-evidence');components.citation(detail,citation,terms);return detail;
}
return {researchOpenCitation,researchAnswerBody,researchCitation,dispose:components.dispose};
}
