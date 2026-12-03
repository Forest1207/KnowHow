import {Fragment} from 'react';
import {createRoot,type Root} from 'react-dom/client';
type Props={title:string;loading:boolean;available:boolean;rules?:Record<string,string>;onView:()=>void;onReload:()=>void};
export function TemplatePanel({title,loading,available,rules,onView,onReload}:Props){
 return <><div className="settings-section-head"><h3>{title}</h3>{!loading&&available&&<button type="button" className="outline" onClick={onView}>查看</button>}</div>{loading?<p className="hint" role="status">正在读取模板…</p>:!available?<button type="button" className="outline" onClick={onReload}>重新读取</button>:<>{rules&&<details className="ai-input-preview"><summary>默认指令与规则</summary>{[['system','默认系统指令'],['schema','默认输出格式'],['transport','传输规则'],['dataScope','资料范围']].map(([key,label])=><Fragment key={key}><h3>{label}</h3><pre className="ai-prompt-text">{rules[key]}</pre></Fragment>)}</details>}<button type="button" className="text-btn" onClick={onReload}>刷新</button></>}</>;
}
const roots=new WeakMap<HTMLElement,Root>();
export function mountTemplatePanel(host:HTMLElement,props:Props){let root=roots.get(host);if(!root){root=createRoot(host);roots.set(host,root)}root.render(<TemplatePanel {...props}/>)}
