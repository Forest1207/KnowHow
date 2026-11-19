# Search improvements: six rounds

No tests, browser sessions, model calls or live source requests are used. Builds are owned by the coordinator. The baseline is the 13 November endpoint-reconnection source.

## Round 1 — Respect the search deadline

The request helper previously clamped an exhausted budget to 1ms and still started the next network request. It now rejects before opening that request, including retries and citation chaining. An oversized Content-Length response now releases its stream before rejecting. Existing source failure reporting is retained. Runtime abort and provider behavior have not been exercised.

## Round 2 — One ranking vote per search source

Strict and relaxed searches previously appended all source ranks, so duplicate hits from the same provider inflated reciprocal-rank fusion. Source records now retain the actual result position as optional `searchRank`; fusion uses the best position per source and provenance deduplication preserves that best rank. Legacy candidates without this metadata retain their existing rank fallback. No identifiers or saved data are migrated. Ranking behavior has not been executed.

## Round 3 — Canonical identifier links

DOI resolver links previously retained query strings/fragments inside the DOI, creating separate identities and wrong resolver targets; a `doi:` prefix before a resolver URL also failed. Resolver URLs now use their pathname after validating the official host and rejecting embedded credentials. Bare DOI suffix punctuation is not stripped. OpenAlex IDs accept surrounding whitespace and the optional trailing slash of a canonical URL. Existing normalized IDs keep the same representation; no saved record is rewritten. Cross-source matching remains unverified at runtime.

## Round 4 — Readable source text without numeric-entity crashes

Crossref/JSON text retained common HTML entities in titles and abstracts while the XML parser called `String.fromCodePoint` on unchecked numeric entities. Common named and valid numeric entities now decode once in the XML parser or JSON source-record metadata path; user queries remain untouched. Invalid/out-of-range Unicode entities remain literal rather than throwing and losing an entire source batch. Existing formatting-tag cleanup remains in place, and unsupported entities remain untouched. This is normalization of fetched source text, not generated scientific content. Provider payloads have not been exercised.

## Round 5 — Evidence-aware fallback questions

Fallback questions previously always used the first citation, even when it had metadata only and later citations had usable passages. They now prioritize supplied full-text passages, then abstracts, preserving citation order within the same evidence level. Passage claims require the explicit `fulltext_passages` level rather than treating missing levels as full text. Comparison prompts use only these supported records. No sources or claims are invented; recommendation quality and UI behavior have not been exercised.

## Round 6 — Preserve complete recommended questions

Both optional dialogue metadata and grounded-answer normalization previously truncated follow-up strings at 180 characters. A cut-off request could therefore be accepted as a question and change the intended scope. Both paths now share normalization that rejects oversized questions instead of clipping them, removes invalid metadata and duplicates before the three-question limit, and leaves the answer intact. Existing context-aware recommendation selection still runs afterwards; no scoring/technical-term heuristic was changed or claimed to improve measured quality. No model responses or conversation execution have been exercised.
