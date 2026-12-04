import {useLayoutEffect,useRef,useState} from 'react';
const choices=[['auto','自动'],['direct','直接回答'],['teach','教学讲解'],['research','研究分析'],['execute','执行协作']];
export function AnswerStyle({host,current}){
 const [selected,setSelected]=useState(choices.some(([value])=>value===host.researchAnswerStyle)?host.researchAnswerStyle:'auto'),[expanded,setExpanded]=useState(false);
 const trigger=useRef(null),menu=useRef(null),opened=useRef(false);
 const enabled=()=>current()&&!host.researchPending&&!host.researchLoading;
 function position(){
  if(!opened.current||!menu.current||!trigger.current)return;
  const anchor=trigger.current.getBoundingClientRect(),node=menu.current,gap=6,edge=8,above=anchor.top-gap-edge,below=window.innerHeight-anchor.bottom-gap-edge,up=above>=node.scrollHeight||above>=below;
  node.style.maxHeight=Math.max(0,up?above:below)+'px';node.style.top=(up?Math.max(edge,anchor.top-gap-node.offsetHeight):anchor.bottom+gap)+'px';node.style.left=Math.max(edge,Math.min(anchor.right-node.offsetWidth,document.documentElement.clientWidth-node.offsetWidth-edge))+'px';
 }
 function close(focus=false){menu.current?.hidePopover();if(focus&&current())trigger.current?.focus()}
 function open(){if(!enabled())return;menu.current.showPopover();position();menu.current.querySelector('[aria-checked="true"]')?.focus({preventScroll:true})}
 useLayoutEffect(()=>{
  const node=menu.current;
  const stop=()=>{window.removeEventListener('resize',position);document.removeEventListener('scroll',position,true)};
  const before=e=>{if(e.newState==='open'&&!enabled()){e.preventDefault();return}opened.current=e.newState==='open';setExpanded(opened.current);stop();if(opened.current){window.addEventListener('resize',position);document.addEventListener('scroll',position,true)}};
  const toggle=e=>{if(e.newState==='open'&&opened.current){position();node.querySelector('[aria-checked="true"]')?.focus({preventScroll:true})}};
  node.addEventListener('beforetoggle',before);node.addEventListener('toggle',toggle);
  return()=>{stop();node.removeEventListener('beforetoggle',before);node.removeEventListener('toggle',toggle);if(opened.current)node.hidePopover();opened.current=false};
 },[host,current]);
 const label=choices.find(([value])=>value===selected)[1];
 return <div className="research-menu-wrap answer-style-picker">
  <button ref={trigger} type="button" id="researchAnswerStyle" className="research-model research-mode research-choice" disabled={host.researchPending||host.researchLoading} aria-haspopup="menu" aria-controls="researchAnswerStyleMenu" aria-expanded={expanded} aria-label={'回答方式，当前为'+label} onClick={()=>{if(enabled()){if(opened.current)close();else open()}}} onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();open()}}}>{label}</button>
  <div ref={menu} id="researchAnswerStyleMenu" className="answer-style-menu" popover="auto" role="menu" aria-label="回答方式" onKeyDown={e=>{
   if(!current())return;const items=[...menu.current.querySelectorAll('[role=menuitemradio]')],index=items.indexOf(document.activeElement);
   if(e.key==='Escape'||e.key==='Tab'){if(e.key==='Escape'){e.preventDefault();e.stopPropagation()}close(true);return}
   const next={ArrowDown:(index+1)%items.length,ArrowUp:(index+items.length-1)%items.length,Home:0,End:items.length-1}[e.key];if(next!==undefined){e.preventDefault();items[next].focus()}
  }}>{choices.map(([value,name])=><button type="button" key={value} className="answer-style-item" role="menuitemradio" aria-checked={selected===value} tabIndex={-1} onClick={()=>{if(!enabled())return;host.researchAnswerStyle=value;setSelected(value);close(true)}}>{name}</button>)}</div>
 </div>;
}
