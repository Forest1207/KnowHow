# Canvas endpoint reconnection

This increment extends the reconstructed 12 November source. It does not replace
or modify the frozen source archive, change storage, migrate user data, or publish.

## Interaction

Selecting a visible connection reveals two screen-sized endpoint handles. Drag a
handle onto another visible node to replace that endpoint. The pointer gesture
uses the existing capture, cancellation, touch/pinch, and edge-auto-pan machinery.
Releasing on empty space, the unchanged endpoint, or the other endpoint does not
save. Escape, lost capture, blur, hidden tab, and navigation cancel an unfinished
gesture. Geometry and the current viewport are not rewritten by reconnection.

Clicking a handle opens a compact target selector rather than the old relationship
form. The connection context menu and relationship inspector offer “更换起点” and
“更换终点”; Alt+Left/Right on a focused connection opens the respective selector.
The selector supports keyboard and touch input, explicit Save, Escape, and Cancel.
Only real nodes in the current scope are replacement candidates. The old endpoint
and opposite endpoint are not replacement options. Existing F2/double-click label
editing and the relationship inspector remain available.

Direct reconnection is limited to edges whose two actual endpoints are visible in
the current scope. A projected subcanvas anchor is never written as a replacement
for its descendant. Cross-scope/projected relations keep the existing relationship
form. Group frames are not nodes. Connection-side placement remains automatic;
this increment does not add persisted fromSide/toSide fields or routing controls.

## Writes and interrupted saves

A reconnection copies the current workspace and changes exactly one `from` or `to`
property on the existing edge. The edge ID, labels (including absent versus empty
imported labels), relation, notes, and other fields are preserved. Both native and
JSON Canvas imported edges use the same existing mutation/revision/history path.

The original complete edge and both original node parent IDs are checked before
submission. The selected target must still exist in this scope. The operation is
bound to the account, session epoch and canvas. Same-edge modified, saving,
checking, uncertain or conflicted label drafts block reconnecting; clean label
drafts are removed before changing endpoint identity. Other label drafts remain.

An attempted save is stored only in an account/session-bound in-memory draft.
Mutation failure is treated as uncertain, not as proof that no write occurred.
A pending tray allows reopening it after dismissal/navigation. In another scope,
an explicit return-to-original-canvas action restores the retry location; it does
not create missing canvases or navigate automatically. “核对云端” only
reads fresh state and checks response freshness. The exact attempted edge clears
the pending intent; the exact original edge with unchanged node scopes enables an
explicit retry; other changes/deletion enter conflict without overwriting or
recreating the edge. There is no automatic retry. Same-edge label/form/delete
operations redirect to the pending intent. Discard is available only after its
uncertainty has been resolved. Pending intents join the existing unload warning
and are not retained after reload.

## Verification status

Static source inspection and `node --check ui/app.js` completed. The integrated
production build (`npm run build`) completed with exit code 0 on 13 November.
No tests, browser interaction, lint, type checking, source synchronization or
publication were performed.
Actual pointer/touch timing, keyboard focus, cancelled requests, concurrent writes,
and server readback behavior remain unverified. This is not a complete Obsidian
Canvas compatibility claim.
