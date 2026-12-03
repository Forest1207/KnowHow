import {useLayoutEffect,useRef} from 'react';
// Bridge native record controllers into React-owned project sections.
export function RecordMount({topic,question,record,renderRecord,compact=false}) {
 const ref=useRef(null);
 useLayoutEffect(()=>{
  const node=ref.current,dispose=renderRecord(node,topic,question,record,{compact});
  return ()=>{node.replaceChildren();queueMicrotask(()=>dispose?.())};
 },[topic,question,record,renderRecord,compact]);
 return <div ref={ref}/>;
}
