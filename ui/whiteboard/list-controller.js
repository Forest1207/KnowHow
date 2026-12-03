export function createBoardListController(runtime){
 function begin(lane){const state=runtime.operations.current,id=(state[lane]||0)+1;state[lane]=id;return ()=>runtime.alive.current&&state[lane]===id}
 async function refresh(){
  if(!runtime.alive.current)return;const current=begin('list');runtime.setLoading(true);runtime.setError('');
  try{const data=await runtime.host.api('/api/canvases');if(current())runtime.setList(data)}catch(e){if(current())runtime.setError(e.message)}finally{if(current())runtime.setLoading(false)}
 }
 async function open(id){
  if(!runtime.alive.current)return;const current=begin('board');runtime.setWorking(true);runtime.setError('');runtime.setDraftOnly(null);
  try{const data=await runtime.host.api('/api/canvases/'+id);if(current())runtime.setBoard(data)}
  catch(e){if(current()){runtime.setError(e.message);const draft=await runtime.readDraft(runtime.host.owner+':'+id).catch(()=>null);if(current())runtime.setDraftOnly(draft)}}
  finally{if(current())runtime.setWorking(false)}
 }
 async function create(event){
  event.preventDefault();const state=runtime.operations.current;if(!runtime.alive.current||!runtime.title.trim()||runtime.working||state.creating)return;
  state.creating=true;const current=begin('board');runtime.setWorking(true);runtime.setError('');runtime.setDraftOnly(null);
  try{const data=await runtime.host.api('/api/canvases',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),title:runtime.title.trim()})});if(current()){runtime.setBoard(data);runtime.setCreating(false);runtime.setTitle('');void refresh()}}
  catch(e){if(current())runtime.setError(e.message)}finally{state.creating=false;if(current())runtime.setWorking(false)}
 }
 return {refresh,open,create};
}
