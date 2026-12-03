import {mountReact,unmountReact} from '../../core/react-mount.jsx';
const reviewFields=[['question','研究问题'],['method','方法'],['conclusions','核心发现'],['contribution','贡献'],['limitations','简评']];
export function AIContent({ai={}}) {
  const review=ai.review;
  const validText=value=>typeof value==='string'&&value.trim()&&value.length<=3000;
  const reading=review?.reading;
  const validReading=reading&&['值得精读','按需阅读','无法判断'].includes(reading.verdict)&&validText(reading.reason);
  const valid=review?.schemaVersion===1&&reviewFields.every(([key])=>validText(review[key]))&&(reading===undefined||validReading);
  if(!valid)return <p className="ai-result">{typeof ai.result==='string'?ai.result:JSON.stringify(ai.result??'',null,2)}</p>;
  return <>{reviewFields.map(([key,label])=><div className="ai-review-section" key={key}><h3>{label}</h3><p className="ai-result">{review[key]}</p></div>)}{validReading&&<div className="ai-review-section"><h3>精读建议 · {reading.verdict}</h3><p className="ai-result">{reading.reason}</p></div>}</>;
}
function ItemAI({item,pending,formatTime,onRun,onSettings,onRecover,showHeading}) {
  const ai=item.ai||{};
  return <div className="detailblock">
    {showHeading&&<h3>AI 解析</h3>}
    {ai.status==='stale'&&<span className="pill">需更新</span>}
    {pending&&<div className="ai-unsaved-reminder notice-box"><p className="hint">有一次解析结果未保存。</p><button type="button" className="outline" onClick={onRecover}>查看未保存的解析</button></div>}
    {ai.result!==undefined&&ai.result!==null&&ai.result!==''&&<AIContent ai={ai}/>}
    {item.aiHistory?.length>0&&<details className="ai-provenance"><summary>历史解析（{item.aiHistory.length}）</summary>{item.aiHistory.map((entry,index)=><details className="ai-history-version" key={entry.id||`${entry.capturedAt||entry.ai?.at||''}:${index}`}><summary>{formatTime(entry.ai?.at||entry.capturedAt)}</summary><AIContent ai={entry.ai||{}}/></details>)}</details>}
    <div className="ai-item-actions"><button type="button" className="outline" onClick={onRun}>{ai.result?'重新解析':'AI 解析'}</button><button type="button" className="text-btn" onClick={onSettings}>管理 AI 服务</button></div>
  </div>;
}
export function renderItemAIView(container,props){return mountReact(container,<ItemAI {...props}/>)}
export const disposeItemAIView=unmountReact;
