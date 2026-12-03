import {useRef} from 'react';
import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function IconButton({icon,label,id,disabled,run}){return <button type="button" className="web-icon" id={id} aria-label={label} title={label} disabled={disabled} onClick={run}><span aria-hidden="true" dangerouslySetInnerHTML={{__html:icon}}/></button>}
function Reader({target,back,forward,icons,sandbox,expired,popupOpen,popupStatus,externalURL,current,act}){
 const input=useRef(null),menu=useRef(null),composing=useRef(false),url=target?.url||'';
 const action=name=>{if(menu.current)menu.current.open=false;act(name)};
 return <div className="web-shell">
  <form className="web-toolbar" onSubmit={event=>{event.preventDefault();if(!composing.current)act('address',input.current.value)}}>
   <div className="web-controls"><IconButton icon={icons.back} label="上一个提交的地址" id="webBack" disabled={!back} run={()=>act('back')}/><IconButton icon={icons.forward} label="下一个提交的地址" id="webForward" disabled={!forward} run={()=>act('forward')}/><IconButton icon={icons.reload} label="重新加载" id="webReload" disabled={!target} run={()=>act('reload')}/></div>
   <input key={url} ref={input} id="webAddress" type="text" inputMode="url" placeholder="输入网址，如 example.com" defaultValue={url} autoComplete="off" spellCheck={false} enterKeyHint="go" aria-label="要打开的 HTTPS 地址" onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}} onKeyDown={event=>{if(event.key==='Enter'&&(composing.current||event.nativeEvent.isComposing||event.keyCode===229))event.preventDefault()}}/>
   <IconButton icon={icons.popout} label="在新窗口打开" id="webPopout" disabled={!target} run={()=>act('popout')}/>
   <details className="web-menu" ref={menu}><summary className="web-icon" aria-label="更多操作" title="更多操作"><span aria-hidden="true" dangerouslySetInnerHTML={{__html:icons.more}}/></summary><div className="web-menu-list">
    {[['reload','重新加载','webMenuReload'],['copy','复制 URL','webCopy'],['popout','在新窗口打开','webMenuPopout']].map(([name,label,id])=><button type="button" className="text-btn" key={name} id={id} disabled={!target} onClick={()=>action(name)}>{label}</button>)}
    {externalURL&&<a href={externalURL} id="webExternal" className="web-external" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={event=>{if(!current())event.preventDefault();if(menu.current)menu.current.open=false}}>在新标签页打开</a>}
    <div className="web-menu-separator"/><button type="button" className="text-btn" id="webClose" disabled={!target} onClick={()=>action('close')}>关闭网页</button>
   </div></details>
  </form>
  {url&&!expired&&target.mode==='frame'?<iframe className="web-frame" id="webFrame" src={url} title={'网页：'+url} referrerPolicy="no-referrer" sandbox={sandbox} allow="fullscreen"/>:<div className="web-empty">
   {!url||expired?<p>输入网址后按回车打开网页</p>:target.mode==='checking'?<p role="status">正在打开…</p>:<><p className="web-current">{url}</p><p className="web-hint" id="webPopupStatus" role="status">{popupStatus}</p><button type="button" className="outline" onClick={()=>act('focus')}>{popupOpen?'切换到窗口':'在新窗口打开'}</button></>}
  </div>}
 </div>;
}
export function renderReader(root,props){return mountReact(root,<Reader {...props}/>)}
export const disposeReader=unmountReact;
