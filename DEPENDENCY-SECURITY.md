# Dependency security review — 2026-10-15

## Scope and result

Bounded maintenance of the existing invite-only application and public login shell. No application routes, membership checks, bootstrap configuration, data, credentials, storage bindings, or audience settings were changed. No exploit requests were sent to production.

The lockfile audit decreased from **30 findings (1 critical, 21 high)** to **23 findings (0 critical, 13 high, 9 moderate, 1 low)**. This is not a claim of zero vulnerabilities. An npm dependency severity or `dev` marker alone does not establish production exploitability.

## Applied compatible patches

- Next and eslint-config-next: 16.3.4 → 16.3.8
- React, react-dom, react-server-dom-webpack: 19.2.6 → 19.2.8, kept aligned
- Vite: 8.0.13 → 8.0.16
- Existing Miniflare sharp override: 0.35.4 → 0.35.5; deduplicated Next sharp also resolves to 0.35.5
- Scoped Vinext image-size override: 2.0.2 → 2.0.3; preserves the current framework version
- Compatible locked leaves: source-map-js 1.2.1 → 1.2.2 and fflate 0.7.4 → 0.7.5

No force-fix, framework migration, or major-version update. Native platform packages changed with their parents. The lockfile is authoritative; use the supported clean installer rather than deleting it and resolving the whole tree.

## Production reachability assessment

1. **Next ImageResponse RCE:** the affected 16.3.4 package was installed, but application code has no `next/og` or `ImageResponse` import and no attacker-controlled SVG image-generation path. The official advisory concerns the Node implementation, not the Edge implementation. The site runs a Vinext Cloudflare Worker, not a Next Node server. No matching reachable application path was identified; this was nevertheless patched. [Official advisory](https://github.com/advisories/GHSA-vcvr-r3jv-pc5j)
2. **React Server Function DoS:** RSC implementation code is present in the production bundle despite the package being listed as a dev dependency. However, the current app only defines `/` and `/api/:path+` route handlers, with no server actions. Vinext conditionally emits action callbacks when `hasServerActions` is true. Inspection of the final generated server entry found no configured `handleProgressiveActionRequest`, `handleServerActionRequest`, `loadServerAction`, or direct `decodeAction`/`decodeReply` invocation. Thus no current exposed action-decoding path was identified. React was still upgraded to the official patched version. The Vite RSC plugin contains an older vendored fallback, but its resolver aliases to the locally installed react-server-dom-webpack when present. The rebuilt output contains React 19.2.8 and no 19.2.6 marker; the top-level dependency must remain installed. `scripts/check-runtime-security.mjs` guards these reviewed build assumptions. Reassess this conclusion if page components or server actions are introduced. [Official advisory](https://github.com/advisories/GHSA-wx67-qw84-cm4g)
3. **Image parsing:** Vinext uses image-size for metadata build processing; the app does not use Next image optimization or OG rendering. Protected uploaded attachments are stored as bytes and previewed in the browser with the existing bounded PDF.js/canvas path. Both image-size and sharp were patched anyway. [image-size advisory](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq), [sharp advisory](https://github.com/advisories/GHSA-wq5f-xc86-pv6w)
4. **Source maps and ZIP parsing:** patched compatible leaves even though the current request handlers do not process user-provided source maps or ZIP archives. [source-map-js advisory](https://github.com/advisories/GHSA-68fv-2mgg-jv7q), [fflate advisory](https://github.com/advisories/GHSA-px8p-9vwx-vf98)

These are source/build-based reachability conclusions, not a penetration test or proof that every possible framework route is harmless.

## Remaining findings and priorities

- **Local development / emulation:** undici and ws under Miniflare/Cloudflare plugin; esbuild under Vite/Wrangler and the database migration tool. The deployed Worker uses Cloudflare's fetch runtime, not the Miniflare server. Keep development/emulation endpoints private; reconsider priority if they are exposed to untrusted networks or proxy untrusted traffic.
- **Build / lint dependency chains:** braces, brace-expansion, micromatch, fast-glob, js-yaml, browserslist and Babel, including aggregate findings reported against Vinext, eslint-config-next and their plugins. Inputs are checked-in build configuration/source, not user workspace documents. Untrusted build inputs require separate isolation and patch review.
- **Installed optional/unreferenced tooling:** fast-uri via the starter's form-resolver/AJV dependency and baseline-browser-mapping under Next/Webpack. They are not imported by the current route-handler application. `npm audit --omit=dev` is not a runtime reachability proof: peer dependencies can be marked production even when their use is tooling-only.
- Larger Cloudflare/Vinext/toolchain updates are deferred to a separate compatibility-tested maintenance change. The remaining findings should not be suppressed or described as fixed.

## Verification

- Supported clean installation passed with a writable npm cache
- 176/176 automated tests passed, including 2 new lockfile security-floor tests, actual local D1/R2 membership/isolation tests, and attachment-preview regression tests
- TypeScript `--noEmit` passed
- Official Sites production build passed, listing only `/` and `/api/:path+` API routes
- `node scripts/check-runtime-security.mjs` passed after the final build, including action callback and old-runtime checks
- No browser visual review, authenticated production data mutation, live model call, or production exploit test was performed
