# Native shape board: first implementation

This is an additive source implementation, not a claim of browser verification.
The pure module is `lib/canvas-shapes.mjs`. It has no browser, network or storage
side effects and must be reused by the UI rather than reimplemented there.

## Persistent model

- A native shape is an existing topic identity with `canvasKind: "topic"` and
  `canvasShape: "rectangle" | "ellipse" | "diamond"`. Its label is `title`.
  The normal title/note draft and revision-checked save own creation and editing.
- `canvasX/Y` are integer world coordinates in ±1,000,000. `canvasW` and `canvasH` are 40–8,000 for native shapes only. These are unrotated boxes. All four fields are explicit
  on new shapes. Existing card defaults and drawing cards are unchanged.
- `canvasFill` and `canvasStroke` accept `none` or a six-digit hex color.
  `canvasStrokeWidth` is finite, 0–16. `canvasStrokeStyle` is solid or dashed.
  Optional defaults are only read at rendering time, never migrated into data.
  The existing six-color `canvasColor` palette remains untouched for cards;
  shape-specific fill controls write `canvasFill`.
- `canvasZ` is an integer 0–10,000 on native shapes and shape sets only.
  Shape paint units form their own plane. Ordinary cards and old/source frames
  keep their existing stacking behavior. Layer operations compact only unit
  ranks; they never reorder `state.topics`, `state.canvasGroups`, or source
  records. Shapes inside a set retain their relative internal order.
- A flat shape set is a native `canvasGroups` record with
  `canvasGroupKind: "shape-set"`, existing `memberIds`, and ordinary x/y/w/h.
  Members must be shapes in the same canvas. No nested sets and no group IDs
  in `memberIds`. Existing membership validation still enforces single ownership
  across both knowledge groups and shape sets. Empty or one-member sets remain
  valid after normal deletion cleanup; creation requires at least two members.

No table, storage backend, local persistence, schema migration, rotation field
or transform placeholder is added. Imported source allowlists are unchanged. Ordinary card width remains 180–640;
source width remains 180–640 and source height remains 80–8,000. The global
height check in canvas-source has a narrow native-shape-only lower-bound branch.

## Pure operations

- `createCanvasShape`: builds a candidate using the caller's reserved draft ID,
  inserts at the front of the shape plane and preserves existing record order.
- `canvasShapePaintUnits`: gives stable back-to-front standalone shapes and
  atomic shape sets. Render-only ordering does not replace workspace arrays.
- `reorderCanvasShapes`: front/back/one-step forward/backward. A selected member
  moves its whole set as a unit. Other card and source records are unchanged.
- `createCanvasShapeSet`: refuses shapes already in any explicit group, rather
  than silently stealing knowledge-group members or nesting shape sets.
- `ungroupCanvasShapeSet`: removes only the set record, preserving topic IDs,
  labels, notes, position/size/style and all existing edges. Former members are
  inserted contiguously at the former group's paint position.
- `expandCanvasShapeSelection` and `moveCanvasShapes`: clicking/dragging a member
  selects/moves the whole set; one shared clamped delta preserves offsets and
  moves the set frame in the same candidate save.
- `resizeCanvasShape`: resizes an ungrouped shape in both axes. Grouped shapes
  require ungrouping first in this first phase. No fake frame-scale command.
- `styleCanvasShapes`: applies fill/stroke changes to a shape selection or the
  entire selected shape set using one candidate save.
- `canvasShapeAnchor`: places four-side and parallel-lane endpoints on the
  actual rectangle, ellipse or diamond contour.
- `canvasShapeContains`: geometric point hit testing, including transparent
  interiors. `canvasShapeResize` computes constrained southeast-handle geometry.

Returned candidates shallow-copy changed arrays and changed records only;
unchanged records are read-only shared references. The UI must pass candidates
through the existing mutation/history path and must not mutate them afterwards.

## Backend compatibility

`pkm.validate` checks shape fields before and after JSON cloning, without adding
or normalizing any values. Existing source and membership validators remain.

`GET /api/state` advertises `canvasShapes: "canvas-shapes-v1"`. A fully integrated
UI sends `X-PKM-Canvas-Shapes: canvas-shapes-v1` on whole-state PUT. The new guard
runs after base validation/revision and existing membership/source guards.
Unaware old pages may edit ordinary records and shape title/note metadata, but
cannot create/delete/reshape/restyle/reorder shapes or change shape sets. A
capable page cannot relabel an existing drawing/card as a shape, nor relabel an
existing knowledge group as a shape set. Creation must use a fresh identity.
Do not advertise this header in the UI until every relevant mutation understands
shape sets. Unaware callers receive a specific refresh-required 409.

## UI integration contract

1. Load the pure module as a versioned browser asset before enabling shape
   actions. Keep the app's existing bootstrap stable; do not convert the entire
   classic script to module mode merely to import these helpers.
2. Add a separate shape insert menu, preserving the drawing dock entry. Carry
   kind and dimensions in the existing in-memory draft; only Save creates data.
3. Render actual SVG primitives with an independently visible focus/selection
   rectangle and accessible label. Use a separate control layer so selected
   handles, menus and editors remain above even the frontmost shape.
4. Apply paint order to both visible nodes and hit-testing; never just change
   the paint without pointer-target order. Contour hit checks must pass through
   the empty corners of ellipse/diamond bounding boxes to shapes behind them.
5. Expand shape-set member selection for mouse, keyboard, shift-toggle, box
   selection, movement, color, layer and deletion. Do not infer membership from
   frame overlap. Mixed card/shape selection still uses the normal node model.
6. Hide shape-set frame resize controls and grouped-member resize controls. The
   ordinary knowledge frame resize keeps its old meaning: bounds only. Group
   movement is translation; it is not member scaling. Use explicit 解组 to alter
   an individual member's size in this first phase.
7. For shape resize, `sizes` is the live source during the gesture. `flush` and
   ResizeObserver must not overwrite preview height using the persisted canvasH.
   Commit W/H together; Esc, blur, account changes and a second touch roll back.
8. Reuse title drafts, ports, edges, relation editor, Undo/Redo and CAS. Preserve
   note/field/question and real endpoint IDs. Do not add a separate save system.
9. Shape creation, geometry and style mutations are disabled when the backend
   shape capability is absent. General editors must not change a shape's kind.
10. Export loss messaging is owned centrally by the parent implementation.
    Standard .canvas has no these shape/style/group semantics: only text-node
    fallback may be exported. Do not broaden import allowlists to round-trip it.

## Deferred real rotation and group transforms

Current nodeBox, box selection, focus/fit, mini-map and ports are axis-aligned.
Before rotation, all consumers need shared local/world/inverse transforms,
rotated bounds, correct point/rectangle hits and contour connection geometry.
CSS rotation alone is not sufficient. Group non-uniform scaling of rotated
members introduces shear; a later design must either restrict scale or model
full affine transforms. This phase adds no fake rotate or group-scale controls.

## Verification boundary

Only source review and `node --check` are permitted for this work. No tests,
application/helper execution, browser, lint, typecheck or build has been run.
`lib/api.ts` is reviewed as source; it is not claimed as TypeScript-checked.
