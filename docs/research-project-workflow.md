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

- `npm run typecheck`
- `NODE_USE_ENV_PROXY=1 npm run build` when this environment requires its outbound proxy.

Browser checks run against local seeded D1, not production: project creation, claim/evidence with selected excerpt, stance columns, task deadline, explicit reading status, CAS conflict and draft review, source updates, mobile editing and horizontal overflow. No paid model calls are required.

Phase 2 AI analysis/ratings, phase 3 canvas references and phase 4 synthesis/export remain separate releases. Phase 1 does not auto-classify evidence, score conclusions or change question status based on counts.

## Phases 2–4: evidence review, canvas references and outputs

The remaining workflow is now implemented. This section supersedes the phase-1 deferral above.

### Evidence analysis and confidence

The evidence analysis page groups each claim's supporting/opposing/background evidence, flags opposing stances as **potential** conflict, detects reused source identifiers and highlights unavailable, changed, metadata-only or note-based sources. It does not infer scientific contradiction from different results or assign confidence from counts. Project- or question-bound AI analysis opens the existing research composer with explicit instructions to compare populations, designs, endpoints, bias and scope; sending uses the normal provider selection and conversation lifecycle.

`assessment.save` records an explicit human rating (claim: 未评估/低/中/高; evidence: 未评估/弱/中/强), required rationale, limitations, conflict explanation and timestamp. A content fingerprint includes the relevant question, evidence relationships, snapshots and current source contents. Material changes mark an assessment for review. Ratings are qualitative judgments, not statistical probabilities. AI recommendations are reviewed through the existing evidence/record editors rather than applied automatically.

### Research whiteboard links

The current UI uses Excalidraw boards, not legacy topic geometry. A project question or record can be added to a selected/new board after previewing its public summary. The project canvas page queries actual live bindings through `GET /api/canvases/research-links?projectId=…`; deleted cards and staged bindings are excluded. Only the board owner receives private source identities.

Repeated additions reuse the same source binding and focus the existing card. Owners can preview source changes and confirm an in-place summary update through `PATCH /api/canvases/:board/bindings/:binding`. Both the previous snapshot digest and the new source digest are checked. The card identity, position and relationships remain; scene text uses the existing autosave and draft flow. Opening the original refreshes the owner's workspace and selects its research question. Ordinary arrows do not modify evidence stances.

Legacy reference contracts remain solely for data compatibility. They are not the current UI's association index.

### PDF excerpts

The PDF reader can save selected text as a Markdown note with an authenticated attachment/page anchor, or as project evidence. Evidence retains `sourceId`, `attachmentId`, physical `page`, exact `quote`, a source fingerprint and capture time. The server checks that the attachment belongs to a live document in the member's workspace. Its level is `user_excerpt`: a user-selected PDF quote, not a server-verified full-text passage. The original can be reopened at the stored page. Missing attachments do not delete quotes; source changes invalidate dependent assessments/output bases.

Papers referenced only through evidence now count toward project reading progress. Tasks provide all/open/overdue filters. Outcomes expose a return to the current research basis; historical versions remain immutable.

### Research outputs

The outputs page generates a research report or review outline from current questions, conclusions, stances, source quotes, limitations, open questions and tasks. Users review/edit the Markdown before `output.save` creates an independent version. AI-assisted outlining uses the current project's server context; AI answers can also be reviewed and saved as reports or outlines from the answer's existing save action. This is a research draft, not a validated systematic review.

Saved versions contain title, type, Markdown with source links/excerpts, capture time and a basis fingerprint. Project changes mark versions as historical without rewriting them. Copying an older version retains its original basis so old material is not presented as current. Export Markdown or JSON; explicitly confirmed deletion removes only that version. Limits: 30 versions per project, 100,000 characters per version, 500,000 bytes per operation request, with the existing 6 MiB workspace limit still enforced. Export/archive old versions when nearing capacity. Generated content is rendered as plain text in the preview, and source links are restricted to HTTP(S).

### Additional verification

Tests cover justified/stale confidence, opposing stances and duplicate sources; idempotent canvas synchronization, generated relations, preserved geometry, missing targets and write guards; immutable source-preserving outputs and stale version basis. Browser verification additionally covered evidence assessment, canvas navigation, duplicate pinning, review-outline download, mobile output layout and project-bound AI drafting without model calls.
