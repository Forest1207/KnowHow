import {createStore} from '../../core/store';
// Server-owned research records retain their existing JSON contract during migration.
type ResearchRecord=Record<string,unknown>;
export type ResearchFile={id?:string;name:string;text:string};
export type ResearchState={
researchQuestion:string;
researchPlan:ResearchRecord|null;
researchSession:ResearchRecord|null;
researchSelection:Set<string>;
researchTypes:Record<string,string>;
researchPending:boolean;
researchEpoch:number;
researchError:string;
researchOwner:string|null;
researchTopic:string;
researchCollection:string;
researchRelation:string;
researchConsent:boolean;
researchFile:ResearchFile|null;
researchMenu:string;
researchProviders:ResearchRecord[]|null;
researchStage:string;
researchConversation:ResearchRecord|null;
researchHistory:ResearchRecord[];
researchInitialized:boolean;
researchLoading:boolean;
researchMode:string;
researchAnswerStyle:string;
researchFocus:Set<string>;
researchRetry:ResearchRecord|null;
researchUncertainId:string;
researchProviderLoad:number;
researchProviderLoading:boolean;
researchPapersOpen:boolean;
researchScrollToEnd:boolean;
researchFollowupsOpen:boolean;
researchLive:ResearchRecord|null;
researchLiveStarted:number;
researchObserver:ResearchRecord|null;
researchJobsCapability:{owner?:string;epoch:number;enabled:boolean}|null;
researchActiveJob:ResearchRecord|null;
researchJobController:AbortController|null;
researchHistoryQuery:string;
researchHistoryProject:string;
researchHistoryNext:number|null;
researchSearchTimer:ReturnType<typeof setTimeout>|null
};
export const researchStore=createStore<ResearchState>({
researchQuestion:'',
researchPlan:null,
researchSession:null,
researchSelection:new Set(),
researchTypes:{},
researchPending:false,
researchEpoch:0,
researchError:'',
researchOwner:null,
researchTopic:'',
researchCollection:'',
researchRelation:'补充',
researchConsent:false,
researchFile:null,
researchMenu:'',
researchProviders:null,
researchStage:'',
researchConversation:null,
researchHistory:[],
researchInitialized:false,
researchLoading:false,
researchMode:'auto',
researchAnswerStyle:'auto',
researchFocus:new Set(),
researchRetry:null,
researchUncertainId:'',
researchProviderLoad:0,
researchProviderLoading:false,
researchPapersOpen:false,
researchScrollToEnd:false,
researchFollowupsOpen:true,
researchLive:null,
researchLiveStarted:0,
researchObserver:null,
researchJobsCapability:null,
researchActiveJob:null,
researchJobController:null,
researchHistoryQuery:'',
researchHistoryProject:'',
researchHistoryNext:null,
researchSearchTimer:null
});
export const researchState=researchStore.state;
