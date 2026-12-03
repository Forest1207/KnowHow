import {createResearchChrome} from './Chrome.jsx';
import {createResearchComposer} from './composer.js';
import {createResearchCandidates} from './candidates.js';
import {createResearchMessages} from './messages.js';
import {createResearchSession} from './session-controller.js';
import {createConversationActions} from './conversation-actions.js';
import {createProcessView,updateLiveProcess} from './process-view.js';
import {mountHistoryPanel} from './HistoryPanel.tsx';
import {researchSourceText} from './citation-model.mjs';
import {createCitationView} from './citations.js';
// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
const {renderComposer}=createResearchComposer(host,{get aiResearchSearch(){return aiResearchSearch},get attachResearchFile(){return attachResearchFile},get loadResearchProviders(){return loadResearchProviders},get switchResearchProvider(){return switchResearchProvider},get stopResearchJob(){return stopResearchJob}});
const {renderResearchResults}=createResearchCandidates(host,{get researchSourceText(){return researchSourceText}});
const {researchJobView,updateResearchJobView,researchBubble,researchTurnView}=createResearchMessages(host,{get researchSelectBranch(){return researchSelectBranch},get researchReviseTurn(){return researchReviseTurn},get researchProcessPanel(){return researchProcessPanel},get researchCurrent(){return researchCurrent},get researchAnswerBody(){return researchAnswerBody},get researchCitation(){return researchCitation}});
const {pollResearchProgress,researchRequestCurrent,adoptResearchResult,startResearchObservation,observeResearchResult,researchCurrent,researchJobsEnabled,watchResearchJob,restoreResearchJob,stopResearchJob,researchHistorySearch,loadResearchHistory,restoreResearchConversation,researchPendingIsStale,recoverResearchPending,loadResearchProviders,switchResearchProvider,attachResearchFile,aiResearchSearch,legacyResearchSearch}=createResearchSession(host,{get researchLiveView(){return researchLiveView},get updateLiveProcess(){return updateLiveProcess},get updateResearchJobView(){return updateResearchJobView},get renderResearchSidebar(){return renderResearchSidebar}});
const {researchSelectBranch,researchReviseTurn}=createConversationActions(host,{aiResearchSearch});
const {researchProcessPanel,researchLiveView}=createProcessView(host);
const {researchOpenCitation,researchAnswerBody,researchCitation}=createCitationView(host);

const chrome=createResearchChrome(host,{get restoreResearchConversation(){return restoreResearchConversation},get researchPendingIsStale(){return researchPendingIsStale},get recoverResearchPending(){return recoverResearchPending},get researchProcessPanel(){return researchProcessPanel}});
function subscriptions(p){renderResearch(p)}

function renderResearchSidebar(){
 let panel=host.$('#researchHistoryPanel');if(!panel){panel=host.el('section','research-history-panel');panel.id='researchHistoryPanel';panel.setAttribute('aria-label','对话记录');host.$('.sidebar-scroll')?.prepend(panel)}
 const rows=host.researchHistory.slice();if(host.researchConversation?.id&&!rows.some(row=>row.id===host.researchConversation.id))rows.unshift(host.researchConversation);
 const run=action=>void Promise.resolve().then(action).catch(error=>host.notify(error.message,true));
 mountHistoryPanel(panel,{rows,selectedId:host.researchConversation?.id,query:host.researchHistoryQuery,project:host.researchHistoryProject,topics:host.workspace.data.topics,navigationBlocked:host.researchNavigationBlocked(),pending:host.researchPending,loading:host.researchLoading,hasMore:host.researchHistoryNext!==null,icon:host.icons.notes,onNew:host.newResearchConversation,onRefresh:()=>run(()=>loadResearchHistory(false)),onQuery:value=>{host.researchHistoryQuery=value;clearTimeout(host.researchSearchTimer);host.researchSearchTimer=setTimeout(()=>run(()=>researchHistorySearch()),300)},onProject:value=>{host.researchHistoryProject=value;run(()=>researchHistorySearch())},onOpen:id=>run(()=>restoreResearchConversation(id)),onHit:(conversationId,turnId)=>run(async()=>{const owner=host.session.user?.id;await restoreResearchConversation(conversationId);if(!host.session.expired&&host.session.user?.id===owner&&host.researchConversation?.id===conversationId)await researchSelectBranch(turnId)}),onMore:()=>run(()=>researchHistorySearch(true))});
}

function renderResearch(p){
 if(host.researchOwner!==(host.session.user?.id||null))host.resetResearch();p.classList.add('research-page');
 renderResearchSidebar();
 p.append(chrome.toolbar());
 const workspace=host.el('div','research-workspace'+(host.researchPapersOpen&&host.researchSession?' papers-open':'')),scroll=host.el('div','research-scroll'),thread=host.el('div','research-thread');scroll.id='researchScroll';scroll.tabIndex=0;scroll.setAttribute('aria-label','对话消息');thread.id='researchThread';thread.setAttribute('aria-busy',String(host.researchPending||host.researchLoading));
 if(!host.researchConversation?.turns?.length&&!host.researchPending&&!host.researchLoading)thread.append(chrome.hero());
 for(const turn of host.researchConversation?.turns||[])thread.append(researchTurnView(turn));
 if(host.researchPending&&host.researchStage==='responding')thread.append(researchBubble(host.researchRetry?.question||host.researchQuestion,host.researchRetry?.file?.name||''));
 if(host.researchPending&&host.researchStage==='responding')thread.append(host.researchActiveJob?researchJobView():researchLiveView());else if(host.researchPending||host.researchLoading)thread.append(chrome.status());
 if(host.researchConversation?.pending&&!host.researchPending)thread.append(chrome.pending());
 if(host.researchError)thread.append(chrome.error());
 scroll.append(thread);workspace.append(scroll);
 if(host.researchSession&&host.researchPapersOpen){const papers=host.el('aside','research-papers');papers.id='researchPapers';papers.tabIndex=-1;papers.setAttribute('aria-label','本次文献');papers.append(chrome.paperHeader());renderResearchResults(papers);papers.querySelectorAll('details').forEach((node,index)=>{if(!node.dataset.researchKey)node.dataset.researchKey='papers:'+host.researchSession.id+':'+index});workspace.append(papers)}

 p.append(workspace);
 p.append(renderComposer());
 if(host.researchScrollToEnd){host.researchScrollToEnd=false;requestAnimationFrame(()=>{if(host.route.view==='subscriptions'){const scroller=host.$('#researchScroll');if(scroller){const last=host.$('#researchThread')?.querySelector('.research-turn:last-of-type');scroller.scrollTop=host.researchPending||!last?scroller.scrollHeight:last.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop-20;if(!host.researchPending&&!host.researchLoading)host.$('#researchQuestion')?.focus({preventScroll:true})}}})}
 if(!host.researchInitialized&&!host.session.expired){host.researchInitialized=true;void loadResearchHistory(true)}
}

return {subscriptions};
}
