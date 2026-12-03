import {createStore} from '../../core/store';
// Editor drafts and DOM handles are owned by the notes feature, not the workspace.
export const notesStore=createStore<{noteDraft:any;noteTimer:ReturnType<typeof setTimeout>|null;noteSaving:boolean;noteQuery:string;noteSource:boolean;activeNoteId:string|null;noteSideTab:'files'|'outline';noteOutlineCollapsed:Set<number>;noteOutlineActive:number;noteSpyFrame:number;noteMenu:any;noteInput:HTMLTextAreaElement|null}>({noteDraft:null,noteTimer:null,noteSaving:false,noteQuery:'',noteSource:false,activeNoteId:null,noteSideTab:'files',noteOutlineCollapsed:new Set(),noteOutlineActive:-1,noteSpyFrame:0,noteMenu:null,noteInput:null});
export const noteState=notesStore.state;
