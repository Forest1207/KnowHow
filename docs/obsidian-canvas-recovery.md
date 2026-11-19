# Obsidian-style Canvas recovery

This document records the 12 November reconstruction. The 13 November endpoint
reconnection increment is described in `canvas-endpoint-reconnect.md`.

This local change starts from the complete published KnowHow v104 source, GitHub commit `b099a1c5f54aa3f0cf597d16d337e9c1dcb1319d`. It reconstructs the node experience; it is not a claim to recover every previously unshipped shape feature.

## Content and controls

- Nodes remain bounded surfaces. Text and Markdown are shown in full inside scrollable content instead of a 130-character excerpt. Ordinary legacy titles stay inside the node; external labels, field pills and permanent relation counts are removed from normal presentation. Existing relation panels and context actions remain.
- New text uses `canvasKind: note`, `canvasText: true`, and the existing `note` body. Its required internal title is derived once on the first explicit save, then retained across uncertain retries. Existing IDs are not converted or migrated.
- The compact bottom-left insertion controls provide text, existing Markdown notes, nested canvas, and existing native shapes. The nonfunctional new-drawing entry is no longer offered; existing drawing records remain intact.
- Selected nodes have floating edit/connect/color/focus/group/delete controls. View, history and relationship controls remain at the right. Blank-space double-click creates a text draft.
- Existing note insertion makes a reference to the same `state.notes` ID, with no copied body. A node with both local content and an existing note reference displays both. Opening a reference uses the existing note editor and return-to-canvas flow. Deleting a canvas node does not delete its referenced note.
- Imported JSON Canvas text remains literal Markdown source. Native Markdown previews reuse the existing parser; task inputs are disabled and detached from editing handlers.

## Geometry and saving

- Valid saved positions and heights are retained. Nodes without an explicit height use a 240px viewport. Unpositioned rows use 300px spacing. No saved coordinates are migrated.
- The existing southeast handle now changes normal-node width and height, including keyboard arrows. Width remains 180–640 and height 80–8000. This is not eight-direction resizing. Existing shape limits and membership behavior stay in place.
- Content can scroll/select text. Border dragging, background pan, Space/middle-button pan, and Ctrl/Cmd-wheel zoom remain. Read-only content does not mutate notes.
- Saving remains explicit. Closing an editor retains its in-memory draft. There is no new persistence configuration or autosave claim.
- Readback adoption requires a nonnegative safe revision at least as recent as current, complete workspace arrays, and identical data when revisions are equal. Note/import/draft recovery is tied to the current owner, epoch, navigation and runtime. New-node uncertainty checks preserve allocated IDs and distinguish incompatible record identity.

## Verification and limits

Source review and JavaScript syntax checks were completed, followed by the normal production build (`npm run build`). No tests, browser session, lint, or typecheck were run. Actual touch, keyboard, IME, concurrent saving, visual rendering, and large-document behavior remain unverified. Long Markdown is not virtualized. Image/file/link Canvas nodes, endpoint reconnection, and previous unpublished rotation/clipboard work are outside this reconstruction. Direct inline edge-label editing was added as the following integrated increment; see `canvas-inline-connection-labels.md`.

References: https://obsidian.md/help/plugins/canvas and https://jsoncanvas.org/spec/1.0/ .
