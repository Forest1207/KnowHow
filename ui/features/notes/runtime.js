import {createEditorController as createEditingController} from './editor.js';
import {createNoteChromeController} from './Chrome.jsx';
import {createNoteSidebarController} from './Sidebar.jsx';
import {createNoteContextController} from './ContextMenu.jsx';
import {mountNoteStatus,disposeNoteStatus} from './NoteStatus.tsx';
// Factories are loaded together; runtime accessors remain live across draft/account changes.
export function createEditorController(runtime){
 const chromeRuntime=Object.create(runtime.chromeRuntime,{disposeNoteStatus:{value:disposeNoteStatus}});
 const ui={
  chrome:createNoteChromeController(chromeRuntime),
  sidebar:createNoteSidebarController(runtime.sidebarRuntime),
  context:createNoteContextController(runtime.contextRuntime),
  mountNoteStatus,
 };
 return {...createEditingController(runtime),ui};
}
