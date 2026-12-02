# Research project workflow — phase 1

Projects retain their existing topic IDs and workspace schema version 2. First edit adds `project.version: 2`, default reading state, task state and an operation receipt list. Read-time defaults do not rewrite the source. Question IDs, record IDs and old source snapshots are preserved.

## Stored records

- Questions retain `kind: question | gap` and the existing four statuses.
- Evidence records have `links: [{claimId, stance}]`. Each relation targets a claim in the same question; stance is 支持 / 反对 / 补充背景 / 待分类. Evidence without a relation appears as unclassified. One evidence may have different stances toward different claims.
- Sources remain snapshots under `sources`. New snapshots include kind, evidence level, source identifier when available, exact selected quote, original section when known, capture time, and source content fingerprint for library items/notes. A fingerprint is only a change detector, not an authenticity guarantee. New snapshots are resolved by the server, never copied from client-provided `sources`.
- Tasks have status 待办 / 进行中 / 已完成 / 已取消 and optional `dueDate: YYYY-MM-DD`. Dates represent a calendar day, not midnight UTC. The UI uses the user's local calendar date to determine overdue tasks.
- `project.reading: [{itemId,status}]` holds explicit 未读 / 阅读中 / 已读 per project/item. Opening an attachment does not mark it read. Repeated question associations count once. Source documents removed from the library are excluded from reading totals; evidence snapshots remain available.

## Writes and recovery

`PATCH /api/projects/:projectId` receives `{revision, requestId, operation}` and returns `{state, revision}` (plus `replayed: true` for an acknowledged retry). Operations: `create`, `question.save`, `question.delete`, `record.save`, `record.delete`, `reading.set`. Record saves can select a library item/note or a citation from an owner-bound saved conversation. Quotes must be exact substrings of that source. The server does not treat metadata as abstract/full-text evidence.

The route uses existing account checks, same-origin enforcement, operation leases and workspace CAS. Each project keeps the last 50 request IDs and SHA-256 operation digests. A replay returns current state without writing; changed content under the same ID is rejected. Older requests beyond the receipt window must still match workspace revision, so stale replays cannot silently overwrite subsequent edits.

Whole-state writes may retain upgraded project data and change unrelated content; they cannot edit, remove, downgrade or introduce upgraded project data. All project edits use the operation endpoint. This also protects old clients and old undo snapshots. State capabilities expose `projects: research-projects-v2`.

Forms retain their initial revision and session-local draft. Failed/uncertain saves retain a stable operation; retry cannot capture new field edits. Explicit loading of latest state preserves the draft and exposes current questions/records for review before a new save. Successful acknowledgement clears the draft. Deleting a question requires confirmation and removes its project records only; deleting a claim unlinks its evidence, retaining evidence and source material.

## Dialogue context

The browser sends project/question binding only. The server loads the authenticated owner's workspace, validates that binding, and assembles context for the exact question (or the entire project). Caller-provided project context is discarded. Binding comparison is symmetric, so neither another project nor an ordinary conversation can reuse a bound conversation with the wrong context.

Context includes user conclusions, selected evidence snapshots, task state, actual available abstracts and user-note excerpts, all with evidence scope labels. It is bounded to 10,000 characters with a count of omitted rows. Source titles/links identify project references; numbered literature citations remain governed by the existing research evidence validator. A missing abstract or an OA URL does not imply a read paper. Saved project records do not depend on the conversation's seven-day lifetime.

## Validation

- `node --test tests/research-projects.test.mjs tests/publication-request.test.mjs`
- `node tests/save-regressions.mjs`
- `npm run typecheck`
- `NODE_USE_ENV_PROXY=1 npm run build` when this environment requires its outbound proxy.

Browser checks run against local seeded D1, not production: project creation, claim/evidence with selected excerpt, stance columns, task deadline, explicit reading status, CAS conflict and draft review, source updates, mobile editing and horizontal overflow. No paid model calls are required.

Phase 2 AI analysis/ratings, phase 3 canvas references and phase 4 synthesis/export remain separate releases. Phase 1 does not auto-classify evidence, score conclusions or change question status based on counts.

### Optional local browser suite

With Playwright available in the Node environment and Chromium installed, start `npm run dev`, visit the local app once, run `node scripts/seed-local.mjs`, then run `node tests/browser/research-projects.cjs`. It only targets `http://127.0.0.1:5173`, creates synthetic project/library records, and writes screenshots under ignored `.tmp/project-ui/`. `CHROMIUM_PATH` selects a system browser. Keep this on a disposable local database. It also simulates a lost successful acknowledgement and verifies retry creates exactly one record.
