# JSON Canvas file/link increment — 2026-11-17

## Baseline and scope
Based on the Library source archive modified 2026-11-15, version 1, including its edge-side/arrow increment. This is an unpublished candidate, not a claim that the deployed site changed.

## Implemented
- Import file and link nodes with the existing bounded geometry/color/stacking contract. Preserve file, optional subpath, and url strings without normalization.
- Count reference nodes in import limits and display the file/link totals and reference-only limitations before saving.
- Permit edges among text/file/link nodes, retaining the previous edge endpoint fields.
- Display file paths without reading/uploading files. Display links without remote previews; only HTTP/HTTPS URLs without embedded credentials receive an explicit open action.
- Edit reference fields in the existing imported-card editor. File subpaths may be added or removed; untouched optional fields remain absent.
- Export file/link nodes as their original JSON Canvas types. Warn that local metadata is omitted from .canvas export.
- Validate reference fields server-side. Advance source capability to v3 so old writers cannot overwrite protected imported records. Frontend and backend must ship together.

## Evidence and limitations
Reference: https://jsoncanvas.org/spec/1.0/ (Version 1.0).
Final production build: npm run build, successful (exit 0). Generated browser assets were refreshed.
No tests, browser interaction, database writes, Obsidian interoperability runs, deployment, repository push, or research-result storage configuration were performed.
File contents, attachments and media previews are not resolved. Non-HTTP(S) links are retained but not opened. Group backgrounds, group-connected edges, arbitrary colors, self-edges, and unrestricted geometry/stacking remain unsupported. Actual save/undo/concurrency and cross-application round trips remain unverified. Existing test expectations for v2 are not updated or executed in this increment.
