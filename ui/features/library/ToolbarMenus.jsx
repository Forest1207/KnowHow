import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function FileChoices({saved,blocked,onPick,onLink}){return <><button type="button" className="text-btn" disabled={blocked} onClick={()=>onPick(true)}>添加文件…</button><button type="button" className="text-btn" disabled={blocked} onClick={()=>onLink(false)}>添加网页链接…</button><button id="libraryAttachButton" type="button" className="text-btn" disabled={blocked||!saved} data-ui-disabled={String(!saved)} onClick={()=>onPick(false)}>附加文件…</button><button id="libraryAttachLinkButton" type="button" className="text-btn" disabled={blocked||!saved} data-ui-disabled={String(!saved)} onClick={()=>onLink(true)}>附加网页链接…</button></>}
export function createToolbarMenus(host,operations){
 const views=new Map();
 function bind(menu,panel,paint){
  const owner=host.session.user?.id,epoch=host.session.epoch;
  const current=()=>views.has(menu)&&menu.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='library'&&!host.workspace.busy;
  const toggle=()=>{if(menu.open)paint(current)};
  views.set(menu,{panel,toggle});menu.addEventListener('toggle',toggle);paint(current);return menu;
 }
 function libraryNewMenu(){
  const menu=host.el('details','library-new-menu'),summary=host.el('summary'),panel=host.el('div','library-type-menu');summary.title='新建条目';summary.setAttribute('aria-label','新建条目');summary.append(host.libraryGlyph('new'),host.el('span','sr-only','＋ 新建条目'));menu.append(summary,panel);
  return bind(menu,panel,current=>mountReact(panel,<>{host.libraryItemTypes.map(([type,label])=><button key={type} type="button" className="text-btn" disabled={host.workspace.busy||host.session.expired} onClick={()=>{if(current()){menu.open=false;host.newLibraryItem(type)}}}>{label}</button>)}</>));
 }
 function libraryFileMenu(){
  const {menu,panel}=operations.libraryPopup('文件操作','attachment');
  return bind(menu,panel,current=>mountReact(panel,<FileChoices saved={host.workspace.data.items.some(item=>item.id===host.route.selected&&!item.deletedAt)} blocked={host.workspace.busy||host.session.expired}
   onPick={standalone=>{if(current()){menu.open=false;operations.pickFile(standalone)}}} onLink={attach=>{if(current()){menu.open=false;operations.libraryLinkEditor(attach)}}}/>));
 }
 function dispose(){for(const [menu,{panel,toggle}] of views){menu.removeEventListener('toggle',toggle);unmountReact(panel)}views.clear()}
 return {libraryNewMenu,libraryFileMenu,dispose};
}
