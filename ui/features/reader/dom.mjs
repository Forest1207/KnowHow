export const node=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n};
export const button=(text,label,fn)=>{const b=node('button',text);b.type='button';b.title=label;b.setAttribute('aria-label',label);b.onclick=fn;return b};
