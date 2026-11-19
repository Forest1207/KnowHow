# Canvas compatibility increment — 2026-11-15

## Plan and scope
Continue the archived 2026-11-14 candidate. Compare JSON Canvas 1.0 edge contracts with the importer, backend validation, renderer, and exporter. Preserve the existing canvas layout; do not publish, run tests, or configure research-result persistence.

## Implemented
- Accept and preserve explicit top/right/bottom/left connection sides for imported text-node edges.
- Accept and preserve none/arrow at either endpoint, including omitted versus explicitly specified defaults.
- Draw source arrows at either end in the canvas and graph view. Only direct canvas endpoints use explicit sides; projected ancestor endpoints retain automatic routing.
- Export the exact optional side and endpoint fields again.
- Expose direction and arrow controls in the existing imported-edge editor. Reuse save and undo flow; invalidate edge geometry after field edits.
- Bump the source-writer capability to v2 so older pages cannot mutate protected imported records under the previous contract. Deploy frontend and backend together.

## Evidence and boundaries
Specification: https://jsoncanvas.org/spec/1.0/ (Version 1.0, 2024-03-11).
Production build completed successfully after the final source edit. Generated public/app.js was refreshed by the build. A preliminary standalone UI sync failed before the existing dependency directory was linked; the subsequent full build completed successfully.
No tests, browser interaction, database writes, or Obsidian round-trip runs were performed. Real save/undo, concurrent edits, marker rendering and port routing are unverified.
Still unsupported: file/link nodes, group backgrounds, group-connected edges, arbitrary colors, self-edges, and unrestricted stacking/geometry. Import continues to stop on unsupported conversions rather than silently discard fields.
No repository push or deployment. No changes to research-result storage configuration.
