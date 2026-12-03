export function createWebProbeController(runtime){
 function webShow(entry){
  const request=++runtime.webProbe,owner=runtime.session.user?.id,epoch=runtime.session.epoch;
  const current=()=>request===runtime.webProbe&&runtime.webTarget()===entry&&!runtime.session.expired&&runtime.session.user?.id===owner&&runtime.session.epoch===epoch;
  entry.mode='checking';runtime.render();
  return Promise.resolve().then(()=>current()?runtime.api('/api/web/frame?url='+encodeURIComponent(entry.url)):null).then(result=>result?.embed===true,()=>false).then(embed=>{
   if(!current())return false;entry.mode=embed?'frame':'window';
   if(runtime.route.view==='web'){if(!embed)runtime.showWebPage(entry.url,true);runtime.render()}
   return true;
  });
 }
 return {webShow};
}
