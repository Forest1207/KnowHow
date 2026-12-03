import {renderPanel,disposePanel} from '../core/react-panel';
export function renderFeatureStatus(host:HTMLElement,failed:boolean,onRetry:()=>void){
 renderPanel(host,current=><>{failed?'页面暂时无法加载':'正在打开…'}{failed&&<button type="button" className="outline" onClick={()=>{if(current())onRetry()}}>重试</button>}</>);
}
export const disposeFeatureStatus=disposePanel;
