import React from 'react';
export function BoardHome({host,working,list,creating,create,title,setTitle,setCreating,error,loading,refresh,boards,open,draftOnly,onExportDraft}){
return <section className="wb-home" aria-label="研究白板">
  <header className="wb-home-header"><div className="wb-home-heading"><button className="wb-navigation" aria-label="打开导航" onClick={()=>host.toggleNavigation?.()}>☰</button><div><h1>研究白板</h1></div></div><button className="primary" disabled={working||!list} onClick={()=>setCreating(true)}>＋ 新建白板</button></header>
  {creating&&<form className="wb-create-form" onSubmit={create}><label htmlFor="wb-title">白板名称</label><div><input id="wb-title" autoFocus maxLength={120} placeholder="例如：文献综述思路" value={title} onChange={e=>setTitle(e.target.value)} required/><button className="primary" disabled={working||!title.trim()} type="submit">{working?'正在创建…':'创建白板'}</button><button type="button" disabled={working} onClick={()=>setCreating(false)}>取消</button></div></form>}
  {error&&<div className="wb-home-error" role="alert"><span>{error}</span><button disabled={loading} onClick={refresh}>重试</button></div>}
  <div className="wb-list-heading"><h2>全部白板 {list&&<span>{boards.length}</span>}</h2><button className="wb-refresh" disabled={loading||working} onClick={refresh}>{loading?'正在刷新…':'刷新列表'}</button></div>
  <div className="wb-board-grid" aria-busy={loading||working}>
   {loading&&!list?<div className="wb-list-loading" role="status"><span className="wb-loader"/>正在读取白板…</div>:boards.map(b=><button disabled={working} className="wb-board" key={b.id} onClick={()=>open(b.id)}><span className="wb-board-symbol" aria-hidden="true">▧</span><div className="wb-board-info"><strong>{b.title}</strong><div><span className="wb-role">{b.role==='owner'?'我的白板':b.role==='editor'?'可编辑':'只读'}</span>{b.shared&&<span className="wb-shared">已共享</span>}</div></div></button>)}
  </div>
  {!loading&&list&&!boards.length&&<div className="wb-empty"><div className="wb-empty-icon" aria-hidden="true">＋</div><h2>从一张白板开始</h2><p>整理研究思路，也可以邀请他人一起编辑。</p><button className="primary" onClick={()=>setCreating(true)}>新建第一张白板</button></div>}
  {working&&<p className="wb-home-progress" role="status">正在打开白板…</p>}
  {draftOnly&&<button onClick={onExportDraft}>导出未同步草稿</button>}
 </section>;
}
