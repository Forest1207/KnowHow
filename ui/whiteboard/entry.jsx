import {createLeaveController} from './leave-controller.js';
import {createBoardListController} from './list-controller.js';
import {createTransferController} from './transfer-controller.js';
import {createSidebarController} from './sidebar-controller.js';
import {createSceneController} from './scene-controller.js';
import {Toolbar} from './Toolbar.jsx';
import {ResearchSidebar} from './ResearchSidebar.jsx';
import {BoardHome} from './BoardHome.jsx';
import './setup.js';
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Excalidraw,convertToExcalidrawElements,restoreElements,reconcileElements,CaptureUpdateAction,exportToBlob,exportToSvg,serializeAsJSON,loadFromBlob} from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import './whiteboard.css';
import {readDraft,writeDraft} from './drafts.js';
import {sceneChanged} from './async.js';
import {plainExport} from '../../lib/whiteboard/model.mjs';
const NEVER=CaptureUpdateAction.NEVER;
const disallowEmbeds=()=>false;
const sanitizePaste=data=>{if(data.elements)for(const e of data.elements)delete e.customData;return true};
const fileData=blob=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob)});
function download(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
const changed=(a,b)=>!b||a.version!==b.version||a.versionNonce!==b.versionNonce;
export function mountWhiteboard(container,host){window.EXCALIDRAW_ASSET_PATH='/whiteboard/';const root=createRoot(container);root.render(<BoardApp host={host}/>);return ()=>root.unmount()}
function BoardApp({host}){
const {refresh,open,create}=createBoardListController({get operations(){return operations},get host(){return host},get setList(){return setList},get setError(){return setError},get setLoading(){return setLoading},get alive(){return alive},get setBoard(){return setBoard},get setWorking(){return setWorking},get setDraftOnly(){return setDraftOnly},get readDraft(){return readDraft},get working(){return working},get setCreating(){return setCreating},get title(){return title},get setTitle(){return setTitle}});
 const [list,setList]=useState(null),[board,setBoard]=useState(null),[error,setError]=useState(''),[working,setWorking]=useState(false),[loading,setLoading]=useState(true),[draftOnly,setDraftOnly]=useState(null),[creating,setCreating]=useState(false),[title,setTitle]=useState('');
 const alive=useRef(true),operations=useRef({});

 useEffect(()=>{alive.current=true;void refresh();if(host.boardId)void open(host.boardId);return()=>{alive.current=false}},[]);

 if(board)return <Editor key={board.id} initial={board} host={host} collaboration={list?.collaborationConfigured} back={()=>{setBoard(null);void refresh()}}/>;
 const boards=list?.boards||[];
 return <BoardHome host={host} working={working} list={list} creating={creating} create={create} title={title} setTitle={setTitle} setCreating={setCreating} error={error} loading={loading} refresh={refresh} boards={boards} open={open} draftOnly={draftOnly} onExportDraft={()=>download('未同步草稿.excalidraw',new Blob([serializeAsJSON(plainExport(draftOnly.elements),draftOnly.appState||{},draftOnly.files||{},'local')],{type:'application/json'}))}/>;
}
function Editor({initial,host,collaboration,back}){
const {exportScene,importFile,exportCanvas}=createTransferController({get host(){return host},get initial(){return initial},get api(){return api},get setError(){return setError},get ctx(){return getContext()},get exportToBlob(){return exportToBlob},get exportToSvg(){return exportToSvg},get serializeAsJSON(){return serializeAsJSON},get plainExport(){return plainExport},get download(){return download},get convertToExcalidrawElements(){return convertToExcalidrawElements},get CaptureUpdateAction(){return CaptureUpdateAction},get loadFromBlob(){return loadFromBlob}});
const {showSources,refreshBinding,previewSource,addSource,showShare,share}=createSidebarController({get host(){return host},get setPanel(){return setPanel},get setSources(){return setSources},get setSourcePreview(){return setSourcePreview},get setError(){return setError},get binding(){return binding},get setSourceChoice(){return setSourceChoice},get ctx(){return getContext()},get endpoint(){return endpoint},get sources(){return sources},get sourceChoice(){return sourceChoice},get api(){return api},get setBinding(){return setBinding},get sourcePreview(){return sourcePreview},get sourceSaving(){return sourceSaving},get setSourceSaving(){return setSourceSaving},get convertToExcalidrawElements(){return convertToExcalidrawElements},get CaptureUpdateAction(){return CaptureUpdateAction},get setMembers(){return setMembers},get hasDirty(){return hasDirty},get setShared(){return value=>{setShared(value);if(value)void connect()}}});
const {statusSafe,persist,hasDirty,loadAssets,receive,acknowledge,prepareImages,flush,schedule,connect}=createSceneController({get setStatus(){return setStatus},get ctx(){return getContext()},get setError(){return setError},get draftKey(){return draftKey},get writeDraft(){return writeDraft},get changed(){return changed},get api(){return api},get endpoint(){return endpoint},get fileData(){return fileData},get setRole(){return setRole},get restoreElements(){return restoreElements},get reconcileElements(){return reconcileElements},get NEVER(){return NEVER},get host(){return host},get collaboration(){return collaboration},get setOnlineCount(){return setOnlineCount},get setConnected(){return setConnected}});
 const {leave}=createLeaveController({get ctx(){return getContext()},get host(){return host},get hasDirty(){return hasDirty},get persist(){return persist},get back(){return back},get setError(){return setError}});
 const api=useRef(null),context=useRef(null),[status,setStatus]=useState('正在载入'),[error,setError]=useState(''),[selection,setSelection]=useState(null),[binding,setBinding]=useState(null),[panel,commitPanel]=useState(''),[members,setMembers]=useState([]),[onlineCount,setOnlineCount]=useState(0),[role,setRole]=useState(initial.role),[connected,setConnected]=useState(false),[initialData,setInitialData]=useState(null),[sources,setSources]=useState([]),[sourceChoice,commitSourceChoice]=useState(''),[sourcePreview,setSourcePreview]=useState(null),[shared,setShared]=useState(initial.shared),[sourceSaving,setSourceSaving]=useState(false);
 const draftKey=host.owner+':'+initial.id;
 function getContext(){
  if(context.current===null)context.current={active:true,role:initial.role,background:initial.scene.appState.viewBackgroundColor||'#ffffff',revision:initial.revision,baseline:initial.scene.elements,baselineIndex:new Map(initial.scene.elements.map(e=>[e.id,e])),elements:restoreElements(initial.scene.elements,null),appState:initial.scene.appState,files:{},pending:null,saving:false,hydrating:true,timer:null,socket:null,reconnect:null,assetMap:new Map(),uploaded:new Set(),selection:'',cursorNames:new Map()};
  return context.current;
 }
 const setPanel=value=>{const ctx=getContext();ctx.sidebarRevision=(ctx.sidebarRevision||0)+1;commitPanel(value)};
 const setSourceChoice=value=>{const ctx=getContext();ctx.sidebarRevision=(ctx.sidebarRevision||0)+1;commitSourceChoice(value)};
 const endpoint=s=>'/api/canvases/'+initial.id+s;

 useEffect(()=>{const ctx=getContext();ctx.active=true;let canceled=false;(async()=>{let draft;try{draft=await readDraft(draftKey)}catch{if(!canceled)setError('本地草稿暂不可读，请重试');return}if(canceled)return;if(draft){ctx.elements=reconcileElements(ctx.elements,restoreElements(draft.elements,null),{});ctx.pending=draft.pending;ctx.appState={...ctx.appState,...draft.appState};ctx.files=draft.files||{};statusSafe('已恢复未同步草稿')}ctx.hydrating=false;setInitialData({elements:ctx.elements,appState:{...ctx.appState},files:ctx.files});void connect();if(host.pendingSource&&initial.role==='owner'){setSources(await host.sources());setSourceChoice(JSON.stringify(host.pendingSource));setPanel('sources')}})();const leave=e=>{if(hasDirty()){e.preventDefault();e.returnValue=''}};const online=()=>{ctx.saving=false;void flush();if(!ctx.socket||ctx.socket.readyState>1)void connect()};const heartbeat=setInterval(()=>{if(ctx.socket?.readyState===1)ctx.socket.send(JSON.stringify({type:'ping'}))},10000);window.addEventListener('beforeunload',leave);window.addEventListener('online',online);return ()=>{canceled=true;if(hasDirty())void persist();ctx.active=false;clearTimeout(ctx.timer);clearTimeout(ctx.draftTimer);clearTimeout(ctx.reconnect);clearTimeout(ctx.ackTimer);clearInterval(heartbeat);ctx.socket?.close();window.removeEventListener('beforeunload',leave);window.removeEventListener('online',online)}},[]);
 const onChange=useCallback((elements,appState,files)=>{const ctx=getContext();if(ctx.hydrating||!ctx.active)return;const changedScene=sceneChanged({elements:ctx.elements,background:ctx.appState.viewBackgroundColor},elements,appState.viewBackgroundColor);ctx.elements=elements;ctx.appState=appState;ctx.files={...ctx.files,...files};const ids=Object.keys(appState.selectedElementIds||{}).sort().join(',');if(ids!==ctx.selection){ctx.selection=ids;const selected=elements.find(e=>appState.selectedElementIds?.[e.id]&&e.customData?.bindingId);setSelection(selected||null);setBinding(null);if(selected){setPanel('record');void host.api(endpoint('/bindings/'+selected.customData.bindingId)).then(value=>{if(ctx.active&&ctx.selection===ids)setBinding(value)}).catch(e=>setError(e.message))}}
  if(changedScene&&ctx.role!=='viewer'&&hasDirty()){statusSafe(navigator.onLine?'未保存':'离线，草稿已保留');clearTimeout(ctx.draftTimer);ctx.draftTimer=setTimeout(persist,150);schedule()}
 },[]);

 const attachCanvas=useCallback(value=>{const ctx=getContext();api.current=value;value.addFiles(Object.values(ctx.files));void loadAssets(ctx.elements);statusSafe(hasDirty()?'未保存':'已保存');if(hasDirty())schedule()},[]);
 const pointerUpdate=useCallback(({pointer})=>{const ctx=getContext(),now=Date.now();if(now-(ctx.lastPointer||0)<50)return;ctx.lastPointer=now;if(ctx.socket?.readyState===1)ctx.socket.send(JSON.stringify({type:'cursor',pointer}))},[]);
 if(!initialData)return <div className="wb-list-loading" role="status">{error?<><span>{error}</span><button onClick={()=>location.reload()}>重新加载</button><button onClick={back}>返回白板</button></>:<><span className="wb-loader"/>正在恢复画布…</>}</div>;
 return <div className="wb-shell"><Toolbar title={initial.title} status={status} role={role} panel={panel} setPanel={setPanel} showSources={showSources} showShare={showShare} importFile={importFile} exportScene={exportScene} exportCanvas={exportCanvas} onBack={leave} onRetry={()=>{const ctx=getContext();ctx.saving=false;void flush()}}/>{error&&<div role="alert" className="wb-error">{error}<button onClick={()=>setError('')}>关闭提示</button></div>}<div className="wb-body"><div className="wb-drawing"><Excalidraw excalidrawAPI={attachCanvas} initialData={initialData} langCode="zh-CN" viewModeEnabled={role==='viewer'} isCollaborating={connected} onChange={onChange} validateEmbeddable={disallowEmbeds} onPaste={sanitizePaste} onPointerUpdate={pointerUpdate} UIOptions={{canvasActions:{loadScene:false,saveToActiveFile:false,export:false}}}/></div>{panel&&<ResearchSidebar panel={panel} setPanel={setPanel} binding={binding} shared={shared} host={host} boardId={initial.id} role={role} sources={sources} sourceChoice={sourceChoice} setSourceChoice={setSourceChoice} sourcePreview={sourcePreview} setSourcePreview={setSourcePreview} previewSource={previewSource} sourceSaving={sourceSaving} addSource={addSource} collaboration={collaboration} share={share} members={members} onRefreshBinding={refreshBinding} onReviewRelation={()=>host.reviewRelation(api.current.getSceneElements(),api.current.getAppState().selectedElementIds,initial.id)}/>}</div></div>;
}
