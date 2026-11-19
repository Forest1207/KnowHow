# Reliability iterations

Six source-reviewed increments on the frozen 13 November reconnection source. No production calls, storage configuration, migrations, permission changes, tests, browser interaction, lint, type checking or application execution. The coordinator performs integrated builds.

## Round 1: Preserve request text integrity

Source finding: Default TextDecoder replaces malformed UTF-8 with U+FFFD before JSON.parse; a syntactically valid body can therefore save altered text.

Change: Reject malformed UTF-8 through the existing invalid-JSON response instead of silently replacing bytes.

Unverified/limits: Actual malformed upload/request behavior has not been exercised; valid UTF-8 and existing JSON object contract are unchanged.

## Round 2: Release interrupted uploads promptly

Source finding: Body reads ignore request.signal, while oversize rejection awaits source cancellation; a stalled stream/cancel promise can retain a request and its operation lease.

Change: Race each read against the request signal and cancel unfinished readers without awaiting producer cleanup. Preserve the 413 and original error outcome.

Unverified/limits: Network interruption and slow producer timing are not exercised. Cancellation is best-effort; it does not guarantee transport closure.

## Round 3: Own binary response chunks

Source finding: readResponseBytes retains source Uint8Array views until the stream ends. A producer reusing its chunk buffer can change previously read PDF/attachment bytes.

Change: Snapshot each byte chunk before reading the next chunk; response limits, deadlines, exports and error codes stay unchanged.

Unverified/limits: No custom stream or attachment execution. Copying adds bounded memory proportional to the existing response byte limit.

## Round 4: Acquire and return the operation atomically

Source finding: Operation acquisition inserts a row and then performs a second SELECT. A failure of that extra read leaves the caller without the handle of a successfully inserted lease.

Change: Use INSERT SELECT RETURNING, already used elsewhere in this D1 codebase, to return id/owner/epoch in the acquisition statement. Remove one DB round trip.

Unverified/limits: No database execution. An uncertain INSERT acknowledgement is still uncertain and no stale-lease expiry or purge bypass is introduced.

## Round 5: Keep committed save responses authoritative

Source finding: api.ts and bulletin-cron await endWorkspaceOperation in finally. A DELETE failure can replace an already successful save result, encouraging a duplicate retry.

Change: Treat operation release as best-effort cleanup and log a fixed diagnostic without user content. Do not replace the primary success or failure.

Unverified/limits: No injected database failure. A failed cleanup can still leave a lease that blocks purge; no lease is forcibly expired or ignored.

## Round 6: Recheck model operation around asynchronous work

Source finding: callModel checks the operation before resolving the active provider, but not again before the paid invoke or before returning its result.

Change: Recheck the operation after provider resolution and after invoke, keeping the existing two-call budget and no automatic retry.

Unverified/limits: No provider or model invocation. A revoked operation after model execution can still incur that already-started charge; the result is not returned as current.

