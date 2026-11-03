// Existing feature fixtures isolate the new persistent operation gate.
// Real D1/R2 owner/race/failure behavior is covered by test-workspace-operations.mjs.
export const isolatedWorkspaceGate=`const beginWorkspaceOperation=async(_db,owner)=>({id:'isolated-feature-test',owner,epoch:0});const assertWorkspaceOperation=async()=>{};const endWorkspaceOperation=async()=>{};`;
