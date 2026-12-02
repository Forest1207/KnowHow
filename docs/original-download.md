# Original PDF downloads

The download path preserves known PDF URLs through research import, library storage, browser requests and server candidate selection. Known links are tried before metadata lookup; Europe PMC records without an open PDF no longer prevent an OpenAlex lookup. Failed known links can fall back to newly discovered locations.

The downloader follows checked HTTPS redirects and recognizes PDF links advertised by article pages (`citation_pdf_url`, `wkhealth_pdf_url`, PDF link types or `.pdf` links). It never treats a login page as a PDF. Downloads retain the 20 MiB limit; HTML is limited to 2 MiB, traversal to 8 hops / 2 article pages, with an overall 20-second deadline and bounded per-target attempts. Network and timeout failures produce actionable retry messages. Private/local destinations and unsafe redirect protocols remain rejected.

Library controls match the exact selected item before falling back to publication identifiers. Two entries for the same DOI/arXiv paper therefore do not send the attachment to the wrong entry. The server uses saved identifiers and checks for source changes before committing. Existing attachments make repeated requests idempotent. Saved originals offer both read and download actions.

## Verification

- `npm run test:downloads`: deterministic regressions for direct links, metadata fallback, article-page discovery, redirects, bad content, size/time limits, cancellation, network error messages, item identity and import persistence.
- `npm run typecheck` and `npm run build`.
- With a disposable seeded local workspace at `http://127.0.0.1:5173`, Playwright and Chromium available: `OA_LIVE_TEST=1 node tests/browser/open-access.cjs`. This opt-in test fetches the public arXiv paper 1706.03762, saves it through the real API/D1/object-storage path, verifies duplicate protection and reload persistence, then compares the browser download with stored bytes using SHA-256. It creates synthetic local records only.

The live browser test requires outbound access from the local Worker runtime. In proxy-only environments, configure the local Miniflare outbound transport to use the environment proxy; `NODE_USE_ENV_PROXY=1` alone configures Node fetch, not workerd's native network transport. The verification environment used a local Miniflare outbound-service adapter; that adapter is not shipped in production. An unavailable external publisher is not evidence of a successful download, and access-controlled PDFs still require the publisher's authorized access route.
