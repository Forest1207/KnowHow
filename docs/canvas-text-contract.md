# Canvas text nodes

`canvasText: true` identifies a native body-first text node with
`canvasKind: "note"`. Its body uses the existing `note` field, limited to
100,000 characters. The existing required `title` remains a separate internal
label; editing the body does not require rewriting it. Base workspace validation
continues to own title, geometry, references, and all other field limits.

The marker is additive. Existing node IDs are not converted or migrated.
Retained text-node IDs cannot lose the marker or change kind. Imported JSON
Canvas records and native shapes cannot also carry the marker; groups and edges
cannot carry it. Text-node IDs must be unambiguous among nodes and groups.
Validation runs on both raw input and the JSON-decoded state, so an explicitly
undefined or false marker cannot be silently removed by serialization.

The state endpoint advertises `capabilities.canvasText: "canvas-text-v1"`.
Whole-state writers send `X-PKM-Canvas-Text: canvas-text-v1` when supporting
text-node creation, deletion, and undo restoration. Older writers may retain
text nodes and make compatible changes to their existing body, title, geometry,
or other ordinary fields, but cannot add or remove text-node IDs. Capability
does not bypass validation, authentication, account checks, operation leases,
revision comparison, or the existing source, shape, and membership guards.

Undo can restore a deleted text-node ID when it is absent from the current
state, using the existing history and revision path. No persistent history or
ID registry is added. Existing `canvasNoteId` references remain references to
the same standalone Markdown notes; local body and referenced body are not
merged or copied by this contract.

No database, storage binding, schema version, migration, or research persistence
is added. This change has source review and JavaScript syntax checking only;
runtime behavior and compatibility have not been tested.
