import {renderPanel} from '../../core/react-panel';
import {FixedRules} from '../../components/AIRules.jsx';
type Props={title:string;loading:boolean;available:boolean;rules?:Record<string,string>;onView:()=>void;onReload:()=>void};
export function TemplatePanel({title,loading,available,rules,onView,onReload}:Props){
 return <><div className="settings-section-head"><h3>{title}</h3>{!loading&&available&&<button type="button" className="outline" onClick={onView}>查看</button>}</div>{loading?<p className="hint" role="status">正在读取模板…</p>:!available?<button type="button" className="outline" onClick={onReload}>重新读取</button>:<>{rules&&<details className="ai-input-preview"><FixedRules rules={rules}/></details>}<button type="button" className="text-btn" onClick={onReload}>刷新</button></>}</>;
}
export function mountTemplatePanel(host:HTMLElement,props:Props){return renderPanel(host,current=><TemplatePanel {...props} onView={()=>{if(current())props.onView()}} onReload={()=>{if(current())props.onReload()}}/>)}
