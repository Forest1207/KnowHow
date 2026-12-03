import {mountProcess} from './Process.jsx';
export {updateLiveProcess} from './Process.jsx';

export function createProcessView(host){
 function researchProcessPanel(process,{live=false,citations=[],key=''}={}){
  const valid=process?.version===1?process:null;if(!valid&&!live)return null;
  const box=host.el('details','research-step research-process-panel '+(live?'research-live':'research-process'));
  box.open=live;if(key)box.dataset.researchKey=key;
  // Native refresh and stream controllers inspect this DOM synchronously.
  mountProcess(box,{process:valid,live,citations,panelKey:key,host});
  return box;
 }
 function researchLiveView(){return researchProcessPanel(host.researchLive,{live:true,key:'live:'+(host.researchRetry?.requestId||host.researchLiveStarted)})}
 return {researchProcessPanel,researchLiveView};
}
