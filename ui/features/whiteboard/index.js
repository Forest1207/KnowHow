import {createWhiteboardLifecycle} from './lifecycle.js';
import {createWhiteboardSources} from './sources.js';
// Feature lifecycle and shared state are supplied explicitly by the workbench.
export function createFeature(host){
const {map}=createWhiteboardLifecycle(host,{get whiteboardSources(){return whiteboardSources},get whiteboardSourceValue(){return whiteboardSourceValue},get whiteboardOpenSource(){return whiteboardOpenSource},get whiteboardReviewRelation(){return whiteboardReviewRelation}});
const {whiteboardSources,whiteboardSourceValue,whiteboardOpenSource,whiteboardReviewRelation}=createWhiteboardSources(host,{});

return {map};
}
