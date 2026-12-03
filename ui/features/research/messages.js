import {createMessageComponents} from './Messages.jsx';
export function createResearchMessages(host,ports){
const components=createMessageComponents(host);
function selectResearchFollowup(turnId,text,context){
 if(context.sessionEpoch!==undefined&&context.sessionEpoch!==host.session.epoch)return false;
 if(host.workspace.busy||host.session.expired||host.researchPending||host.researchLoading||host.researchUncertainId||host.researchConversation?.pending||!ports.researchCurrent(context.epoch,context.owner)||host.researchConversation?.id!==context.conversationId)return false;
 const turn=host.researchConversation?.turns?.at(-1);if(turn?.id!==turnId||turn.status!=='complete'||!turn.answer?.followUps?.some(value=>typeof value==='string'&&value.trim()===text))return false;
 if(host.researchQuestion.trim()&&host.researchQuestion.trim()!==text){host.notify('输入框中已有草稿，请先发送或清空');host.$('#researchQuestion')?.focus();return false}
 host.researchQuestion=text;host.researchMode='auto';host.researchRefresh();host.$('#researchQuestion')?.focus({preventScroll:true});return true
}
function researchTurnView(turn){
 const box=host.el('article','research-turn');box.dataset.turnId=turn.id;
 const process=ports.researchProcessPanel(turn.process,{citations:turn.answer?.citations||[],key:'turn:'+turn.id});
 const answer=turn.answer||{},citations=Array.isArray(answer.citations)?answer.citations:[],evidence=new Map();let answerBody=null,note=null;
 if(answer.silent!==true){
  const terms=host.evidenceSearchTerms(turn.question,[],[...(turn.plan?.blocks||[]).flat(),...(turn.process?.search?.plan?.blocks||[]).flat()]);
  citations.forEach(c=>evidence.set(String(c.number),ports.researchCitation(c,terms)));
  answerBody=ports.researchAnswerBody(answer.text,evidence,answer.citationMentions);
  if(turn.status==='complete'&&answer.text){
  const sources=citations.map(c=>{
   const url=host.safeURL(c.url)||host.safeURL(c.landingUrl)||(c.doi?'https://doi.org/'+encodeURI(c.doi):'');
   const passages=[...new Set([c.webExcerpt,c.quote,...(c.passages||[]).map(p=>p.excerpt)].filter(Boolean))];
   return ['['+c.number+'] '+c.title,url,...passages.map(p=>'> '+p.split('\n').join('\n> '))].filter(Boolean).join('\n\n');
  });
   note=host.researchNoteAction(['# '+turn.question,answer.text,...sources].join('\n\n'),'answer-'+turn.id);
  }
 }
 components.turn(box,{turn,process,answerBody,evidence,note,select:selectResearchFollowup},current=>{
  const latest=()=>current()?host.researchConversation?.turns?.find(t=>t.id===turn.id):null;
  return {
   revise(edit){const target=latest();if(target&&!host.researchPending)void ports.researchReviseTurn(target,edit)},
   save(){const target=latest();if(target?.status==='complete'&&target.answer?.text)host.saveProjectAnswer(target,Array.isArray(target.answer.citations)?target.answer.citations:[])},
   branch(selected){
    const target=latest();if(!target||host.researchPending)return;
    const branches=host.researchConversation.branches||[],parent=branches.find(b=>b.id===turn.id)?.parentId||null;
    if(!branches.some(b=>b.id===selected&&b.parentId===parent))return;
    let id=selected;const seen=new Set();while(!seen.has(id)){seen.add(id);const child=branches.filter(b=>b.parentId===id).at(-1);if(!child)break;id=child.id}
    void Promise.resolve(ports.researchSelectBranch(id)).catch(error=>{if(current())host.notify(error.message,true)});
   }
  };
 });
 box.querySelectorAll('details').forEach((node,index)=>{if(!node.dataset.researchKey)node.dataset.researchKey=turn.id+':'+index});
 return box;
}
return {researchJobView:components.stream,updateResearchJobView:components.updateStream,researchBubble:components.bubble,selectResearchFollowup,researchTurnView};
}
