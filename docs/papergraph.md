# PaperGraph in the attachment Reader

Open a PDF and use **证据图 → 生成证据图**. Only generation uses the active
member-owned model; no extra confirmation dialog. Reopening a completed graph
does not call the model. Results are cached for this attachment in this
browser, keyed by member ID and PDF fingerprint. Export portable HTML or a
ZIP data package to move it to another computer. The ZIP includes the
extracted text of the paper. Nothing from the upstream demo paper ships.

The generation pass reads the text layer and preserves physical page and
text-item locations. It makes independent coverage/inventory calls before
synthesis, reconciles exact condition labels, validates with the pinned
upstream Python runtime in a Web Worker, and runs one targeted repair when
validation catches errors. An unvalidated graph is never shown. If text
coverage is incomplete, the extraction records limitations. Scans need OCR.
Numeric content and quotations stay in the source language in both views.
The compact/full views, UI, and standalone exporter come from upstream.

A fresh checkout fetches and verifies the pinned Pyodide distribution from npm
in `node scripts/sync-ui.mjs` (also run by the app build). The deployment
packages those exact runtime bytes; subsequent builds reuse verified assets.

## Generation recovery

Missing paper IDs, absent graph collections, and null collection entries are
returned as repair diagnostics instead of throwing before the review pass.
The review receives the original frozen coverage and authoritative spans;
it runs at most once, and its output must still pass the same validator.
A failed review never becomes a displayed or cached graph. Reader failures
include the current generation stage and preserve provider/configuration
errors instead of reporting an unrelated workspace-save conflict.

Run `node --test scripts/test-papergraph-repair.mjs` for recovery regressions.
Browser verification uses a three-page PDF built from the pinned upstream
CC0 synthetic fixture, fixture model responses, the real PDF.js extraction
and Python validator, Chinese localization, local cache, viewer/source bridge,
and HTML/ZIP export. Fixture responses do not verify a live provider call.
