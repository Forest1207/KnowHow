export type Listener = () => void;
/** One owner for each state domain. Subscribers receive a stable snapshot per microtask. */
export function createStore<T extends object>(initial: T) {
 const listeners=new Set<Listener>();
 let snapshot=Object.freeze({...initial}),scheduled=false;
 const publish=()=>{scheduled=false;snapshot=Object.freeze({...state});for(const listener of listeners)listener()};
 const state=new Proxy({...initial},{set(target,key,value){if(Object.is(Reflect.get(target,key),value))return true;Reflect.set(target,key,value);if(!scheduled){scheduled=true;queueMicrotask(publish)}return true}});
 return {state,getSnapshot:()=>snapshot,subscribe(listener:Listener){listeners.add(listener);return()=>{listeners.delete(listener)}},patch(value:Partial<T>){Object.assign(state,value)}};
}
// Workspace JSON remains governed by the server's versioned schema during the DOM migration.
export const workspaceStore=createStore<{data:Record<string,unknown>|null;revision:number|null;busy:boolean}>({data:null,revision:null,busy:false});
export const sessionStore=createStore<{user:{id:string;displayName?:string;email?:string;role?:string}|null;expired:boolean;epoch:number}>({user:null,expired:false,epoch:0});
export const routeStore=createStore({view:'library',collection:'all',selected:null as string|null,query:'',tag:'',detailTab:'reading'});
export const workspace=workspaceStore.state,session=sessionStore.state,route=routeStore.state;

/** Independent task lanes; a provider request never locks document edits. */
export const taskStore=createStore<{active:Readonly<Record<string,string>>}>({active:{}});
export async function runTask<T>(key:string,label:string,action:()=>Promise<T>):Promise<T|undefined>{
 if(taskStore.state.active[key])return;
 taskStore.state.active={...taskStore.state.active,[key]:label};
 try{return await action()}finally{const next={...taskStore.state.active};delete next[key];taskStore.state.active=next}
}
