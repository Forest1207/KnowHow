// Explicit runtime ports keep this component independently testable.
export function createCanvasImportActions(runtime){
async function canvasImportReconsider(modal,attempt){
 if(!runtime.canvasImportAttemptCurrent(attempt)||attempt.status!=='retry')return;
 if(!runtime.canvasImportPlanCurrent(modal,attempt.plan,attempt.base)){attempt.status='uncertain';attempt.error='资料或草稿已变化，请先再次只读核实。';runtime.canvasImportPaintAttempt(attempt);return}
 const plan=attempt.plan,base=attempt.base;
 if(!await runtime.promptDialog({title:'再次提交原计划',message:'以原 ID 和原计划再次提交？若期间资料变化，保存会被拒绝。',confirmLabel:'再次提交'}))return;
 if(attempt.plan!==plan||attempt.base!==base||!runtime.canvasImportAttemptCurrent(attempt)||attempt.status!=='retry'||!runtime.canvasImportPlanCurrent(modal,attempt.plan,attempt.base))return;
 void runtime.canvasImportSubmit(modal,attempt)
}
async function canvasImportReview(modal,attempt,repreview){
 if(!runtime.canvasImportVisible(modal)||!runtime.canvasImportAttemptCurrent(attempt)||!runtime.canvasImportReady(modal)||(repreview?!runtime.canvasImportSupported()||attempt.status!=='advanced':attempt.status!=='review'&&!(attempt.status==='uncertain'&&attempt.checked)))return;
 const status=attempt.status,plan=attempt.plan,sourceToken=attempt.sourceToken;
 if(!await runtime.promptDialog({title:repreview?'重新预览导入':'结束本批核实',message:repreview?'此前保存仍无法确认。确认已核查画布，并重新预览？新计划可能造成重复。':'确认已人工核查并结束此批核实？此前保存仍无法确认，刷新后也没有防重复记录。',confirmLabel:repreview?'重新预览':'结束核实'}))return;
 if(attempt.status!==status||attempt.plan!==plan||attempt.sourceToken!==sourceToken||(repreview&&!runtime.canvasImportSupported()))return;
 if(!runtime.canvasImportVisible(modal)||!runtime.canvasImportAttemptCurrent(attempt)||!runtime.canvasImportReady(modal))return;
 const source=attempt.source;runtime.canvasImportAttempt=null;modal.source=null;modal.sourceToken=null;modal.preview=null;modal.base=null;modal.status='choose';modal.error='';
 if(repreview&&source&&runtime.canvasParent===attempt.parentId){modal.source=source;modal.sourceToken=source.token;runtime.canvasImportPreview(modal,source)}else runtime.canvasImportPaint(modal)
}
function canvasImportReset(modal,attempt){if(!runtime.canvasImportVisible(modal)||!runtime.canvasImportAttemptCurrent(attempt)||attempt.status!=='present'||!runtime.canvasImportReady(modal)||!runtime.canvasImportSupported())return;runtime.canvasImportAttempt=null;modal.status='choose';modal.error='';runtime.canvasImportPaint(modal);modal.input.focus()}
function canvasImportLocate(modal,attempt){
 if(!runtime.canvasImportVisible(modal)||!runtime.canvasImportAttemptCurrent(attempt)||attempt.status!=='present'||!runtime.canvasImportReady(modal))return;
 const ids=attempt.ids,parentId=attempt.parentId;runtime.canvasImportDismiss();if(runtime.canvasParent!==parentId)runtime.canvasOpen(parentId);if(!runtime.canvasRuntime?.locateImported?.(ids))runtime.notify('导入内容当前不可定位，请在目标画布查看',true)
}
return {canvasImportReconsider,canvasImportReview,canvasImportReset,canvasImportLocate};
}
