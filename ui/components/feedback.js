/** Toast lifecycle is isolated so an older timeout cannot dismiss a newer message. */
export function createFeedback({document:doc=document,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let timer=null,sequence=0;
 function clearMessages(){
  sequence++;clearTimer(timer);timer=null;
  for(const id of ['error','notice']){const node=doc.getElementById(id);if(node){try{node.hidePopover?.()}catch{}node.hidden=true}}
  doc.querySelectorAll('.dialog-error').forEach(node=>node.remove());
 }
 function notify(message,error=false){
  clearMessages();if(!message)return;
  const current=sequence,node=doc.getElementById(error?'error':'notice');if(!node)return;
  node.textContent=message;node.className='feedback-toast';node.setAttribute('popover','manual');node.setAttribute('aria-live',error?'assertive':'polite');
  const close=doc.createElement('button');close.type='button';close.className='feedback-close';close.setAttribute('aria-label','关闭提示');close.onclick=clearMessages;node.append(close);
  (doc.querySelector('dialog[open]')||doc.body).append(node);node.hidden=false;try{node.showPopover?.()}catch{}
  timer=setTimer(()=>{if(current===sequence)clearMessages()},error?6000:3000);timer?.unref?.();
 }
 return {notify,clearMessages,dispose:clearMessages};
}
