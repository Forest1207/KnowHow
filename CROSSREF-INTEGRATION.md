# Crossref bounded incremental retrieval

`lib/crossref.mjs` is standalone and has no import-time requests. It does not enable scheduling, send mail, read credentials, or call a model. Run `node --test test-crossref.mjs` and `npx eslint lib/crossref.mjs test-crossref.mjs`.

## API integration contract

1. Load the authenticated owner's state and database revision. Reserve the request using the existing owner CAS/throttle. Only accept a subscription ID from the client; obtain query, date, and progress from server storage. Do not accept arbitrary client checkpoint/watermark/cursor fields as authoritative.
2. Invoke `runCrossrefSearch({query: sub.query, fromDate: sub.fromDate, checkpoint: sub.searchProgress ?? null})`. Default budget is at most three 100-record requests and 25 seconds. Request timeout is at most 10 seconds. `maxPages` allows 1–10 and `rows` 1–1000. No background work is spawned.
3. Atomically merge returned `items` through `mergeCrossref`, save `sub.searchProgress = result.checkpoint`, and update the owner's database revision with CAS. This must happen for a partial result or recoverable error too. Only set `sub.lastSuccess = checkpoint.watermark` when `result.complete`. Do not set it to the finish time: the fixed upper bound is older than that time. Do not migrate the old `lastSuccess` directly into a new checkpoint: the old query/configuration wasn't fingerprinted.
4. A response with `error` may still contain successful pages that must be saved. Surface the error and a continue action while retaining progress; `complete: false` means pending work, not failed exhaustion. `retryAt` is a UTC timestamp; disable continuation until due. `dense_window` or `scope_limit` requires narrowing the query/date scope. A query or date change resets progress and watermark safely on the next request.
5. For stronger durability, use `onPage({items, checkpoint, expectedRevision})`: merge and persist each page together before the next request. Its `expectedRevision` is the module's progress revision, NOT the owner's database revision. Carry the owner database revision separately, require both to match, and update that revision after each successful commit. On any CAS/storage rejection, abort; do not blind-retry stale results. The module propagates callback exceptions. A page save and checkpoint save must never be separate writes. When using onPage, returned `items` are a receipt; do not merge them a second time.
6. Validate a stored/imported `searchProgress` using `validateCrossrefCheckpoint`. Prefer excluding server-owned progress from generic client library writes/imports, or clearing progress on import/config edit. The validator checks structure, not authenticity. Do not trust `lastSuccess` supplied by the browser.
7. Show `checkpoint.pages`, `fetched`, `unique`, `restarts`, and pending count as cumulative progress within the current fixed window. `fetched` includes repeated pages; `unique` deduplicates normalized DOI within that window. Library merge totals (added/updated) are separate and should be accumulated by the API if needed. `total-results` is advisory and never proves completion.

## Dates and freshness

- Without an explicit date the first run defaults to the last 90 days; continuation retains that date. The existing UI should also default new subscriptions to a sensible recent range instead of an old hard-coded date.
- New keyword discovery runs request `score` descending so the bounded first pages favor relevance, not recent metadata reindexing. An optional `ranking: "relevance"` checkpoint marker pins that ordering through continuation and partition restarts. Existing unmarked checkpoints retain `indexed` descending; journal-only initial runs do too. Subsequent incremental runs use `indexed` ascending. No saved-query key or database schema changes are required. Publication dates remain filters, not cursor sorting, and index time must not be labeled as publication freshness. List/UI freshness should continue sorting actual publication dates. Ranking does not guarantee exact matches or replace human relevance review.
- Both publication and indexed bounds stay fixed throughout a run. Completion alone advances the watermark. Next incremental run overlaps by two days, permitting harmless re-merges at inclusive boundaries and modest indexing lag.
- Crossref is a changing search index, not a transactional snapshot. Reindexing can move records during a run; overlap mitigates but cannot guarantee complete coverage of every late arrival. Publication date is a discovery-scope filter, not a completeness guarantee. Crossref is not all publishers or full-text search.

## Cursor expiry and bounded state

Cursors expire after five idle minutes. At four minutes, or a server cursor-expiry response, the module splits the remaining indexed partition into two non-overlapping second-resolution ranges, restarts the new partition at `*`, and deduplicates already captured DOI. This converges to smaller bounded searches instead of replaying the same first page forever. First-run partitions are visited newer first; incremental ones older first. The overall fixed window is unchanged, and every partition must finish before advancing the watermark. A very broad initial range may require multiple continuations/splits; narrowing the topic helps. A dense single-second partition that cannot finish before cursor expiry stops explicitly rather than silently declaring success. At most 20,000 unique DOI are retained per window; exceeding that budget requires a narrower query. Existing library limits may be lower.

## Rate limits and deployment constraint

Production transport uses the public pool (no personal email transmitted), one concurrent request, at least one second between requests, honors stricter `x-rate-limit-limit`/`x-rate-limit-interval`, and respects Retry-After on 429/503. It serializes callers in the same module isolate and reads response bodies before releasing the slot. No automatic retry burst is used.

**Multiple server isolates/processes sharing an outbound IP need a shared outbound rate gate** (for example a Durable Object queue) before claiming global compliance. Per-owner throttles and the in-isolate queue are not a distributed rate limiter. A supplied `fetchImpl` is intended for tests or an already rate-limited transport; it bypasses the built-in queue. Do not deploy a multi-instance globally compliant claim without that gate. No transport secret or invented polite-pool contact is needed.

## Official sources checked 2026-10-15

- Crossref's July 21, 2026 announcement supersedes older generic rate tables: public lists 1/s, polite lists 3/s; response headers indicate the applicable limit: https://community.crossref.org/t/refining-rest-api-limits-for-improved-stability-and-reliability/16137
- Cursor lifecycle and stopping on a short page: https://api.crossref.org/swagger-ui/index.html
- Fixed upper indexed bounds, reindexing caveats, inclusive date precision, and meanings of created/update/indexed dates: https://www.crossref.org/documentation/retrieve-metadata/rest-api/tips-for-using-the-crossref-rest-api/

Tests use synthetic metadata and mock responses; no live account, model, or external write was used. Official documentation was inspected through public web reads. A live Crossref API integration check and authenticated UI continuation test are not claimed by these unit tests.

## Relevance ordering verification (2026-11-01)

Crossref documents `score` / `relevance` sorting in its [official REST API reference](https://github.com/CrossRef/rest-api-doc#sorting). Its [August 2026 cursor update](https://community.crossref.org/t/changes-to-cursors-filtering-and-sorting-in-the-rest-api/16246) forbids publication-date sorts, not score sorting, and requires unchanged request parameters across cursor pages. This bounded ranking change preserves existing cursors and leaves the older conservative idle-splitting implementation unchanged; that announcement also states that current cursors no longer expire, so the expiry discussion above describes this client policy rather than the current upstream lifecycle. No live search recall claim is made by mocked regression tests.
