import {useLayoutEffect,useRef} from 'react';
import {flushSync} from 'react-dom';
import {mountReact} from '../../core/react-mount.jsx';
function Viewer({bundle,viewer,locate}){
 const host=useRef(null);
 useLayoutEffect(()=>{if(bundle)return viewer(host.current,bundle,event=>locate(event,bundle))},[bundle,viewer,locate]);
 return <div className="papergraph-host" ref={host}>{!bundle&&<div className="papergraph-empty"><span className="papergraph-eyebrow">主张 · 证据 · 原文</span><h2>看清文献的论证脉络</h2><p>从核心主张出发，查看研究结果、证据关联与待解问题。点击证据可返回 PDF 原文。</p><p className="reader-hint">点击上方“生成证据图”开始。</p></div>}</div>;
}
function Panel({state,actions,attachment,viewer,locate}){
 const exports=useRef(null);useLayoutEffect(()=>{if(state.busy&&exports.current)exports.current.open=false},[state.busy]);
 return <><div className="papergraph-actions"><button type="button" className="reader-tool-button" onClick={actions.hide}>返回 PDF</button><div className="papergraph-title"><strong>证据图</strong><span>{attachment.name||attachment.filename||'当前文献'}</span></div><button type="button" className="reader-tool-button reader-primary" disabled={state.busy||!state.canGenerate} onClick={()=>actions.run()}>{state.saved?'重新生成':'生成证据图'}</button><button type="button" className="reader-tool-button" hidden={!state.busy} onClick={actions.cancel}>取消</button><details className="papergraph-exports" ref={exports} hidden={!state.saved}><summary>导出</summary><button type="button" className="reader-tool-button" hidden={!state.saved} disabled={state.busy} onClick={()=>actions.run('export')}>离线 HTML</button><button type="button" className="reader-tool-button" hidden={!state.saved} disabled={state.busy} title="下载图、覆盖计划、校验报告和 PDF 提取文字" onClick={()=>actions.run('package')}>导出证据包</button></details></div><span className="papergraph-status" role="status">{state.status}</span><Viewer bundle={state.saved} viewer={viewer} locate={locate}/></>;
}
export function createPapergraphPanel(panel,props){
 let unmount=null;
 return {paint(state){panel.setAttribute('aria-busy',String(state.busy));flushSync(()=>{unmount=mountReact(panel,<Panel {...props} state={state}/>)});},dispose(){unmount?.();unmount=null}};
}
