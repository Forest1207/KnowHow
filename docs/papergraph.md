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
Run `node --test tests/papergraph.test.mjs` for the upstream/WASM and Reader
pipeline checks. The browser fixture in `tests/fixtures/papergraph/browser`
can be copied temporarily to `public/papergraph/__qa` and opened with Sites
preview. It supplies a synthetic three-page PDF and deterministic model
outputs. Never leave this fixture in the public build.
