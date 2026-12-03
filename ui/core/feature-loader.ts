type View=(host:HTMLElement)=>void;
type ModuleFactory={createFeature:(context:any)=>Record<string,View>};
export function createFeatureLoader(loaders:Record<string,()=>Promise<ModuleFactory>>,context:any,scopeKey:()=>string=()=>''){
 const installed=new Map<string,Record<string,View>>(),pending=new Map<string,Promise<Record<string,View>>>();
 let generation=0;
 function load(name:string){
  if(installed.has(name))return Promise.resolve(installed.get(name)!);
  let promise=pending.get(name);
  if(!promise){promise=Promise.resolve().then(()=>loaders[name]()).then(module=>{const feature=module.createFeature(context);installed.set(name,feature);return feature}).finally(()=>pending.delete(name));pending.set(name,promise)}
  return promise;
 }
 return {invalidate(){generation++},render(name:string,entry:string,host:HTMLElement){
  const token=++generation,scope=scopeKey();
  if(installed.has(name)){installed.get(name)![entry](host);return}
  const status=document.createElement('div');status.className='feature-loading';status.setAttribute('role','status');status.textContent='正在打开…';host.replaceChildren(status);
  void load(name).then(feature=>{if(token!==generation||scope!==scopeKey()||!host.isConnected)return;host.replaceChildren();feature[entry](host)},()=>{if(token!==generation||scope!==scopeKey()||!host.isConnected)return;status.textContent='页面暂时无法加载';const retry=document.createElement('button');retry.type='button';retry.className='outline';retry.textContent='重试';retry.onclick=()=>this.render(name,entry,host);status.appendChild(retry)});
 },load};
}
