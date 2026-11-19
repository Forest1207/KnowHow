# Inline connection labels

This document records the 12 November label-editing increment. The later endpoint
reconnection increment is described in `canvas-endpoint-reconnect.md`.

Double-click a visible connection or its label to edit its label in a compact
viewport-space editor. F2 on an already focused edge, the connection context
menu, and the relationships panel provide equivalent entry points. A mouse
single-click waits 500 ms before opening the existing relationship inspector;
keyboard Enter/Space opens it immediately. Pending inspection is cancelled by
another pointer action, keyboard action on the edge, or canvas disposal.

The editor retains the real relationship ID even when its visible endpoints
are projected through a subcanvas. Only native `label` or imported `canvasLabel`
is changed. Endpoint IDs, relationship kind, notes, and other fields are copied
from the current record. The imported label-field checkbox distinguishes an
absent field from a present empty label. Native empty-label fallback remains
unchanged. Editing and then undoing the displayed text preserves the original
raw label, including existing whitespace and newlines.

Enter or Save explicitly submits through the existing revision-checked mutation
and history path. Escape, collapse, outside pointer actions, and navigation
retain session drafts without saving. A draft tray exposes changed, conflicted,
or uncertain labels, including those whose edge is no longer visible. Explicit
discard is available after an uncertain write has been read back. Drafts are
account/epoch bound, participate in the existing unload warning, and are not
stored across reloads.

A failed or unverified mutation is never retried automatically. Read-only
verification uses a fresh state response, checks response freshness, and compares
the same edge identity and exact attempted label. Unchanged base labels permit
an explicit retry; changed labels require explicit re-editing; changed endpoints,
relationship kind, source type, or deletion require discarding the old draft.
No edge is recreated. Async UI updates are scoped to the original canvas,
account, session epoch, navigation, and draft.

The input DOM remains in place during incremental graph updates. Background
synchronization disables write actions but does not freeze local text input.
Composition capture remains bound to the same draft opening, so a late input
from a dismissed editor cannot overwrite a newer opening. The editor's own
saving/checking/uncertain intent stays immutable.

This is a reconstructed increment on the recovered v104 source, not a recovery
of the previous candidate's exact bytes. Source review and JavaScript syntax
checking were used. The integrated production build completed successfully. No tests, browser
interaction, type checking, lint, or publication were performed. Actual mouse timing, touch,
IME, navigation and concurrent request behavior remain unverified. Endpoint
reconnection and media-node support are not implemented here.
