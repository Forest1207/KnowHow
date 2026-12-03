import {renderPanel} from '../core/react-panel';
export function renderConnectionError(host:HTMLElement,onReconnect:()=>void){
 return renderPanel(host,current=><><h2>暂时无法打开云端资料库</h2><button type="button" onClick={()=>{if(current())onReconnect()}}>重新连接</button></>);
}
