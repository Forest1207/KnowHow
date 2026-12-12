import {renderFeatureStatus,disposeFeatureStatus} from '../components/FeatureStatus';
type View=(host:HTMLElement)=>void;
type ModuleFactory<Context>={createFeature:(context:Context)=>Record<string,View>};
export function createFeatureLoader<Context>(loaders:Record<string,()=>Promise<ModuleFactory<Context>>>,context:Context,scopeKey:()=>string=()=>''){
 const installed=new Map<string,Record<string,View>>(),pending=new Map<string,Promise<Record<string,View>>>();
 let generation=0,activeStatus:HTMLElement|null=null;
 function clearStatus(){if(activeStatus){disposeFeatureStatus(activeStatus);activeStatus.remove();activeStatus=null}}
 function load(name:string){
  if(installed.has(name))return Promise.resolve(installed.get(name)!);
  let promise=pending.get(name);
  if(!promise){promise=Promise.resolve().then(()=>loaders[name]()).then(module=>{const feature=module.createFeature(context);installed.set(name,feature);return feature}).finally(()=>pending.delete(name));pending.set(name,promise)}
  return promise;
 }
 function render(name:string,entry:string,host:HTMLElement){
  const token=++generation,scope=scopeKey();clearStatus();
  const current=()=>token===generation&&scope===scopeKey()&&host.isConnected;
  function status(failed:boolean){
   if(!current())return;
   if(!activeStatus){activeStatus=document.createElement('div');activeStatus.className='feature-loading';activeStatus.setAttribute('role','status');activeStatus.setAttribute('aria-live','polite');host.replaceChildren(activeStatus)}
   const node=activeStatus;
   renderFeatureStatus(node,failed,()=>{if(current()&&node.isConnected&&host.contains(node))render(name,entry,host)});
  }
  function show(feature:Record<string,View>){
   if(!current())return;clearStatus();host.replaceChildren();
   try{feature[entry](host)}catch{status(true)}
  }
  if(installed.has(name)){show(installed.get(name)!);return}
  status(false);void load(name).then(show,()=>status(true));
 }
 return {invalidate(){generation++;clearStatus()},render,load};
}
