import {renderReferenceCard,disposeReferenceCard} from './ReferenceCard.jsx';
const mark=(row,on)=>{if(row){row.classList.toggle('active',on);row.setAttribute('aria-expanded',String(on))}};
export function createReferenceCardController(host) {
  let active=null;const pending=new Map();
  const sameSession=scope=>!host.session.expired&&host.session.user?.id===scope.owner&&host.session.epoch===scope.epoch;
  const current=scope=>active===scope&&sameSession(scope)&&scope.node.isConnected&&scope.row.isConnected;
  function closeReferenceCard(){
    const card=active;active=null;if(!card)return;
    mark(card.row,false);disposeReferenceCard(card.node);card.node.remove();
    document.removeEventListener('pointerdown',card.outside,true);document.removeEventListener('keydown',card.key,true);
    document.removeEventListener('scroll',card.position,true);window.removeEventListener('resize',card.position);
  }
  function position(card){
    if(!current(card))return;
    const rect=card.row.getBoundingClientRect(),vw=globalThis.innerWidth||window.innerWidth||1280,vh=globalThis.innerHeight||window.innerHeight||800;
    const width=Math.min(560,Math.max(280,rect.left-24),vw-24),height=card.node.offsetHeight||240;
    card.node.style.width=width+'px';card.node.style.left=Math.max(12,Math.min(rect.left-width-12,vw-width-12))+'px';card.node.style.top=Math.max(12,Math.min(rect.top,vh-height-12))+'px';
  }
  function paint(card){if(current(card))renderReferenceCard(card.node,{reference:card.ref,detail:card.detail,owned:Boolean(host.referenceInLibrary(card.ref)),adding:card.adding,actions:card.actions})}
  async function load(card){
    if(!current(card)||card.loading)return;
    card.loading=true;card.detail=undefined;paint(card);
    const key=host.referenceDetailKey(card.ref);let request=pending.get(key);
    if(!request){request=Promise.resolve().then(()=>host.api('/api/references/detail',{method:'POST',body:JSON.stringify({reference:{pmid:card.ref.pmid||'',doi:card.ref.doi||'',title:card.ref.title||''}})}));pending.set(key,request)}
    try{const detail=await request;if(!sameSession(card))return;host.referenceDetailCache.set(key,detail);if(current(card)){card.detail=detail;paint(card)}}
    catch(error){if(current(card)){card.detail={error:error.message||'摘要读取失败'};paint(card)}}
    finally{card.loading=false;if(pending.get(key)===request)pending.delete(key)}
  }
  function openReferenceCard(ref,row,item){
    if(active?.ref===ref){closeReferenceCard();return}
    closeReferenceCard();if(host.session.expired||!row.isConnected)return;
    const node=host.el('div','reference-card');node.id='referenceCard';node.setAttribute('role','dialog');node.setAttribute('aria-label',ref.title||'参考文献');node.tabIndex=-1;
    const card={ref,row,node,item,owner:host.session.user?.id,epoch:host.session.epoch,adding:false,loading:false,detail:host.referenceDetailCache.get(host.referenceDetailKey(ref))};
    card.position=()=>position(card);
    card.outside=event=>{if(active===card&&!node.contains(event.target)&&!card.row.contains(event.target))closeReferenceCard()};
    card.key=event=>{if(active===card&&event.key==='Escape'){event.preventDefault();closeReferenceCard();card.row.focus?.()}};
    card.actions={
      safeURL:host.safeURL,position:card.position,retry:()=>load(card),
      bindLink:(anchor,url)=>{host.routeToBrowser(anchor,url);const navigate=anchor.onclick;anchor.onclick=event=>{if(!current(card)){event.preventDefault();return}navigate?.call(anchor,event)}},
      add:async()=>{
        if(!current(card)||card.adding||host.workspace.busy)return;
        const owned=host.referenceInLibrary(ref);if(owned){closeReferenceCard();host.revealLibraryItem(owned.id);return}
        card.adding=true;paint(card);
        try{await host.importReferenceToLibrary(ref,card.detail&&!card.detail.error?card.detail:{});if(current(card)&&host.referenceInLibrary(ref))closeReferenceCard()}
        catch(error){if(current(card))host.notify(error.message||'加入文库失败',true)}
        finally{card.adding=false;if(current(card))paint(card)}
      }
    };
    active=card;mark(row,true);document.body.append(node);paint(card);
    document.addEventListener('pointerdown',card.outside,true);document.addEventListener('keydown',card.key,true);
    document.addEventListener('scroll',card.position,true);window.addEventListener('resize',card.position);
    if(!card.detail)void load(card);
  }
  return {openReferenceCard,closeReferenceCard,get current(){return active}};
}
