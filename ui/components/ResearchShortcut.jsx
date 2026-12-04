import {useSyncExternalStore} from 'react';
import {mountReact} from '../core/react-mount.jsx';
const compactViews=new Set(['notes','map','web','bulletin','journals','wechat']);
/** Reuse the research route and its persisted drafts instead of mounting a second composer. */
export function ResearchShortcut({store}){
 const route=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 return compactViews.has(route.view)?<a className="research-shortcut" href="#subscriptions">问问资料库</a>:null;
}
export function mountResearchShortcut(document,store){
 const host=document.createElement('div');host.className='research-shortcut-host';document.body.append(host);
 const dispose=mountReact(host,<ResearchShortcut store={store}/>);
 return ()=>{dispose();host.remove()};
}
