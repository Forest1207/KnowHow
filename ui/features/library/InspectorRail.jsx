import {mountReact,unmountReact} from '../../core/react-mount.jsx';
function Glyph({html}) {return <span className="library-glyph" aria-hidden="true" dangerouslySetInnerHTML={{__html:html}}/>}
function InspectorRail({collapsed,sections,paneIcon,onToggle,onSection}) {
  return <><button type="button" className="library-pane-toggle" aria-label={collapsed?'展开条目窗格':'收起条目窗格'} title="开/合条目窗格" aria-expanded={!collapsed} aria-controls="libraryInspectorContent" onClick={onToggle}><Glyph html={paneIcon}/></button>
    {sections.map((section,index)=><button type="button" key={index} aria-label={section.label} title={section.label+(section.disabled?'（请先选择条目）':'')} disabled={section.disabled} data-ui-disabled={section.disabled?'true':undefined} onClick={()=>onSection(section)}><Glyph html={section.icon}/></button>)}
  </>;
}
export function createInspectorRailController(host) {
  let active=null;
  function dispose(){if(active){unmountReact(active.nav);active=null}}
  function mountLibraryInspectorRail(detail,hasItem) {
    dispose();
    const owner=host.session.user?.id,epoch=host.session.epoch,selected=host.route.selected;
    const nav=host.el('nav','library-section-index');nav.setAttribute('aria-label','条目章节');
    const sections=[...detail.children].filter(node=>node.tagName?.toLowerCase()==='details').map(node=>{
      const summary=node.children[0],label=summary._libraryLabel||summary.childNodes?.[0]?.textContent||summary.textContent.replace('＋',''),glyph=host.librarySectionGlyph(label);
      node.dataset.sectionLabel=label;summary.prepend(host.libraryGlyph(glyph));return {node,label,icon:host.libraryGlyph(glyph).innerHTML};
    });
    if(!hasItem)for(const[label,glyph]of [['信息','info'],['摘要','abstract'],['附件','attachment'],['笔记','note'],['文库和分类','library'],['标签','tag'],['相关','related']])sections.push({label,icon:host.libraryGlyph(glyph).innerHTML,disabled:true});
    const content=host.el('div','library-inspector-content');content.id='libraryInspectorContent';content.append(...detail.children);detail.replaceChildren(content,nav);
    const scope={nav};active=scope;
    const current=()=>active===scope&&detail.isConnected&&!host.session.expired&&host.session.user?.id===owner&&host.session.epoch===epoch&&host.route.view==='library'&&host.route.selected===selected;
    function paint(){
      const page=host.$('#content');if(page)page.dataset.inspectorCollapsed=String(host.collapsed);
      mountReact(nav,<InspectorRail collapsed={host.collapsed} {...{sections}} paneIcon={host.libraryGlyph('pane').innerHTML}
        onToggle={()=>{if(current()){host.collapsed=!host.collapsed;paint()}}}
        onSection={section=>{if(current()&&!section.disabled&&section.node?.isConnected){host.collapsed=false;paint();section.node.open=true;section.node.scrollIntoView?.({block:'start'})}}}/>);
    }
    paint();
  }
  return {mountLibraryInspectorRail,dispose};
}
