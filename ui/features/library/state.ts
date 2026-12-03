import {createStore} from '../../core/store';
export type LibraryItem={id:string;title:string;[key:string]:any};
export type LibraryDraft={item:LibraryItem;base:LibraryItem;owner:string;epoch:number;isNew:boolean;changed:Set<string>;generation:number;dirty:boolean;error:string;composing?:boolean;review?:boolean};
export const libraryDrafts=new Map<string,LibraryDraft>();
export const libraryStore=createStore({saving:false});
export const libraryState=libraryStore.state;
