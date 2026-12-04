import {mountHistoryPanel,disposeHistoryPanel} from './HistoryPanel.tsx';
export function createResearchHistory(host,ports){
 let active=null,navigation=0;
 function clearSearch(view){if(view?.timer){clearTimeout(view.timer);if(host.researchSearchTimer===view.timer)host.researchSearchTimer=null;view.timer=null}}
 function dispose(){if(!active)return;const view=active;active=null;view.disposed=true;clearSearch(view);view.observer.disconnect();disposeHistoryPanel(view.panel)}
 function render(){
  if(host.route.view!=='subscriptions'||host.session.expired)return;
  let panel=host.$('#researchHistoryPanel');if(!panel){panel=host.el('section','research-history-panel');panel.id='researchHistoryPanel';panel.setAttribute('aria-label','对话记录');host.$('.sidebar-scroll')?.prepend(panel)}
  if(!panel.isConnected)return;
  const owner=host.session.user?.id,sessionEpoch=host.session.epoch,epoch=host.researchEpoch;
  if(active&&(active.panel!==panel||active.owner!==owner||active.sessionEpoch!==sessionEpoch))dispose();
  if(!active){const view={panel,owner,sessionEpoch,epoch,timer:null,disposed:false,observer:new MutationObserver(()=>{if(!panel.isConnected&&active===view)dispose()})};view.observer.observe(document.body,{childList:true,subtree:true});active=view}
  const view=active;if(view.epoch!==epoch){clearSearch(view);view.epoch=epoch}
  const valid=()=>active===view&&!view.disposed&&panel.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===sessionEpoch&&(host.route.view==='subscriptions'||host.researchInlineOpen);
  const current=()=>valid()&&host.researchEpoch===epoch;
  const run=action=>{if(current())void Promise.resolve().then(()=>{if(current())return action()}).catch(error=>{if(current())host.notify(error.message,true)})};
  const available=id=>host.researchConversation?.id===id||host.researchHistory.some(row=>row.id===id);
  const open=(id,turnId)=>{
   if(!current()||host.researchNavigationBlocked()||!available(id))return;
   if(turnId&&!host.researchHistory.some(row=>row.id===id&&row.hits?.some(hit=>hit.id===turnId)))return;
   clearSearch(view);const sequence=++navigation;
   void (async()=>{
    let restoringEpoch=epoch;
    try{
     const pending=ports.restoreResearchConversation(id);restoringEpoch=host.researchEpoch;await pending;
     if(turnId&&valid()&&navigation===sequence&&host.researchEpoch===restoringEpoch&&host.researchConversation?.id===id&&!host.researchNavigationBlocked())await ports.researchSelectBranch(turnId);
    }catch(error){if(valid()&&navigation===sequence&&host.researchEpoch===restoringEpoch)host.notify(error.message,true)}
   })();
  };
  const rows=host.researchHistory.slice();if(host.researchConversation?.id&&!rows.some(row=>row.id===host.researchConversation.id))rows.unshift(host.researchConversation);
  mountHistoryPanel(panel,{rows,selectedId:host.researchConversation?.id,query:host.researchHistoryQuery,project:host.researchHistoryProject,topics:host.workspace.data.topics,navigationBlocked:host.researchNavigationBlocked(),pending:host.researchPending,loading:host.researchLoading,hasMore:host.researchHistoryNext!==null,icon:host.icons.notes,
   onNew:()=>{if(current()&&!host.researchNavigationBlocked()){clearSearch(view);navigation++;host.newResearchConversation()}},
   onRefresh:()=>run(()=>ports.loadResearchHistory(false)),
   onQuery:value=>{if(!current())return;host.researchHistoryQuery=value;clearSearch(view);const project=host.researchHistoryProject;view.timer=setTimeout(()=>{if(host.researchSearchTimer===view.timer)host.researchSearchTimer=null;view.timer=null;if(current()&&host.researchHistoryQuery===value&&host.researchHistoryProject===project)run(()=>ports.researchHistorySearch())},300);host.researchSearchTimer=view.timer},
   onProject:value=>{if(!current())return;clearSearch(view);host.researchHistoryProject=value;run(()=>ports.researchHistorySearch())},
   onOpen:id=>open(id),onHit:open,onMore:()=>run(()=>ports.researchHistorySearch(true))});
 }
 return {render,dispose};
}
