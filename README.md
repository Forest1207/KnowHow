# 知域 · 个人研究资料库 v2

## 开始修改

这是知域的可编辑源码快照；不包含真实用户资料、附件、运行时数据库、密钥或旧 Git 历史。

- **开发指南： [DEVELOPMENT.zh-CN.md](DEVELOPMENT.zh-CN.md)** — 修改入口、本地运行、测试与部署边界。
- 改交互：`ui/app.js`；改样式：`ui/style.css`；改界面结构：`ui/index.html`。
- Node.js ≥ 22.13.0，依次运行 `npm run install:ci`、`node scripts/sync-ui.mjs`、`npm run dev`。
- 项目使用 Vinext、Cloudflare D1/R2 和 Sites 身份网关；完整登录需要隔离的开发数据库与获准账户，不能仅凭源码访问现有资料。
- **推送到 GitHub 不会自动部署线上网站。** 本仓库未配置自动发布；不要将其当作 GitHub Pages 静态项目。

以下保留项目功能说明及历史实现记录；其中历史测试/审计结果并不代表每次新克隆的验证结果。

Invite-only application with a public login shell, same project and URL as v1. Vinext + Cloudflare Worker, D1 structured workspace (per authenticated Site user), R2 attachments. Platform authentication headers are trusted only behind Sites dispatch; do not expose this Worker outside that boundary.

## Features
Three-column library, metadata, human notes, tags and multiple collections; knowledge topics and directed relationships; protected attachment upload/download (20 MB/file); explicit v1/v2 JSON merge migration with original local backup; server-side Crossref manual incremental search and DOI deduplication with metadata history (20 versions).

Cloud writes use optimistic revision checks. Frontend PUT is followed by GET/readback before success is reported. Original browser key `zhiyu-workspace-v1` is never changed. JSON exports exclude attachment binary data. Imported attachments/AI evidence cannot be fabricated; files must be re-uploaded. AI providers can be configured per user in encrypted storage; model calls require explicit confirmation and have not been live-verified in this task. Daily/weekly subscription preferences can be saved, but background scheduling is not connected and activation is rejected server-side.

Crossref searches fetch up to three 100-record cursor pages per click, within a bounded request budget. Each successful page and its fixed-window checkpoint are committed together; partial/error states offer explicit continuation or retry and never advance the completion watermark. Expired cursors split and replay fixed windows with DOI deduplication. Completed queries use a two-day indexing overlap on subsequent runs. A D1-backed lease enforces one in-flight Crossref request across isolates, at least one second between requests, and Retry-After. Search results are metadata, not full text. Preprints/published drafts are explicitly distinguished; users must check the original source.

## Development
- `node scripts/sync-ui.mjs` copies tracked `ui/` sources to the served HTML module and public assets.
- Run the Sites dependency/build helpers per installed Sites skill.
- `npm run db:generate` for new schema changes. Applied migrations are immutable.
- `node --test test-v2.mjs` runs validation/API tests and real local Miniflare D1/R2 round trips.
- Runtime secrets are managed by Sites: BETTER_AUTH_SECRET for password sessions and PKM_PROVIDER_ENCRYPTION_KEY for encrypted provider configuration; no values are committed.

## Verification limits
Local D1/R2 writes/readbacks, byte-identical attachments, cross-user rejection, CAS and import validation are tested. Hosted migrations and private deployment must be verified from native Sites deployment status. A successful deployment alone does not prove authenticated production writes. Browser QA should be performed through the permitted cloud browser; local preview requires its own local-only identity fixture and must never be deployed.

## Historical implementation notes
The following version notes describe prior iterations; current behavior is summarized above and in the authentication section below.

## Frontend refresh (v3)
A restrained three-pane knowledge workspace inspired by the information architecture of ima, Notion and Obsidian, with original branding and styles. Sidebar quick search (Cmd/Ctrl+K), new-item entry, tag and date/title sorting, reading/property/attachment tabs, responsive collapsible navigation, and an actual data-backed SVG knowledge graph. Graph rendering caps nodes at 80; the relationship index retains all records.

Design references inspected: https://ima.qq.com/ , https://www.notion.com/help/navigate-with-the-sidebar , https://obsidian.md/help/plugins/graph . No third-party implementation code or branding copied.

`node --test test-ui.mjs` runs DOM-contract regression checks using a lightweight local test double: all four views, search/filter/sort/selection, detail tabs, editor forms, graph nodes/edges and empty states. It is not a browser visual, responsive-layout or production E2E test. Existing v1 `test.cjs` and `test-model.cjs` target retired code and are not the current regression suite.

## Reference-led UI refresh (v4)
The supplied visual reference informs a lavender framed app, indigo work surface, purple navigation, cyan/magenta abstract covers, compact banner, rounded knowledge cards and right-hand reading panel. This is an original CSS-art interpretation, not a copy of the screenshot or its community/NFT content. No wallets, trades, fake statistics or seeded records are introduced. Existing API routes, data bindings, user data, import flow and AI-unavailable state are unchanged. Decorative artwork is aria-hidden; reduced-motion preferences are respected including programmatic mobile scrolling. The regression suite includes decorative rendering/data-preservation checks. Browser visual QA remains unavailable under the existing browser access restriction; DOM, API, persistence and build checks are separate from visual verification.

## Appearance controls (v5)
The header's 外观 button opens independent layout, palette, and accent settings. Library (three panes), Reading (two panes with drawer navigation), Gallery (real record cards plus detail), and Focus (current reading detail with explicit exit) all share the existing data and controls. Three palettes cover the application, forms, dialogs and SVG graph. Accent presets and validated six-digit HEX colors calculate AA-contrast black/white button labels and readable link/focus colors. Changing appearance only changes document attributes/CSS variables, preserving search, selection and open editor drafts. Settings are stored separately in browser localStorage under `zhiyu-appearance-v1`; they are not cloud-synced and never touch old migration data. Invalid/unavailable storage falls back safely; mobile adapts without rewriting the desktop preference. Collapsed navigation is inert for keyboard users, and reduced motion is honored.

`node --test test-appearance.mjs test-ui.mjs test-v2.mjs` covers layout/theme combinations, persisted preferences, resets, focus exit, malformed storage, HEX validation, contrast calculation, UI-state contracts, and existing API/D1/R2 behavior. These are automated contract/backend tests, not browser visual or production authenticated-write verification. Prior browser URL access restriction is respected; no alternative browser route was used.

## Chat-style interface (v6)
Replaced gallery and layout controls with a neutral, collapsible sidebar, recent document history, lower-left personal account menu, two-column Chinese settings, single-column document reading and a bottom real library-search composer. Light/dark/system appearance uses a new local preference key and does not touch stored workspace data. Official ChatGPT settings screenshot and public page were inspected: https://help.openai.com/en/articles/11958281-updating-your-visual-experience-on-chatgpt and https://chatgpt.com/. No OpenAI branding or pretend model connection. Old test-appearance.mjs targets retired v5 controls and is not a v6 check. The requested fast publication runs syntax, focused UI contract smoke and build only; full backend and visual/browser regression were not rerun.

## AI service configuration (v7)
The v6 appearance is preserved. Settings → AI 服务 stores multiple OpenAI-compatible provider configurations and switches the active one. UI interaction patterns reference the official CC Switch README at https://github.com/farion1231/cc-switch (presets/custom providers, explicit Enable); no third-party code copied.

Keys are submitted only by the user in a password form. The server encrypts them with AES-256-GCM, fresh 96-bit nonces and owner/config-ID authenticated data. `PKM_PROVIDER_ENCRYPTION_KEY` is a 32-byte hex runtime secret managed through Sites; never put a real value in source, local storage, backups, or logs. Losing/replacing this master secret makes old saved provider keys unreadable. The separate D1 `ai_providers` table stores ciphertext; normal workspace export/import excludes provider configuration. API responses report only `hasKey`. Endpoint changes require a freshly entered key. Secrets are never returned to the UI; error logs contain status only.

Save/enable do not contact model services. Only explicit confirmation of a test or single-document parse calls the selected provider. Tests send `Reply with OK.`; parsing sends title, authors and at most 20,000 characters of abstract (no notes or attachments). Parsing is an AI interpretation of metadata, not full-text analysis. Output caps are 16/1,000 tokens, not monetary guarantees; users should set budgets at their provider. Requests require authenticated Site identity and same-origin writes, recheck the consented provider/endpoint/model, reject non-HTTPS/private/IP endpoints, check public DNS immediately before the request, reject redirects, time out after 45 seconds, and throttle each provider to 15 seconds. No background analysis, retries, or failover are enabled. Model results do not alter original notes.

Tests: `node --test test-providers.mjs test-v2.mjs test-ui.mjs` uses synthetic test credentials only, real local D1/R2 persistence and mock model responses. No real provider key or paid model call was used in development. Authenticated hosted UI and actual-provider compatibility need the user's first configuration/test; deployment status is not evidence of a live model call.

SSRF boundary: DNS checks are defense-in-depth, not IP pinning. Outbound connections use Cloudflare Workers global fetch with no trusted private origin or private-network binding. This relies on the Workers outbound proxy public-Internet restriction (https://developers.cloudflare.com/workers/reference/security-model/#api-design); do not add private origins/bindings without a new security review. Post-call persistence failure returns the sanitized result for copying with an explicit possible-billing/no-retry warning.

## Account flow (v10)
The owner initialized their trusted Site identity while the Site was owner-private. Its workspace key remains the original Site user ID, preserving existing data. `OWNER_BOOTSTRAP_ENABLED=false` permanently closes initialization. The public audience exposes only the login shell; workspace access still requires active membership. Never revert to a bootstrap-enabled version while public.

Public Sites officially support optional platform ChatGPT sign-in: https://learn.chatgpt.com/docs/sites?surface=web . Sites dispatch owns `/signin-with-chatgpt` and `/signout-with-chatgpt`; do not implement them. Actual production dispatch was checked with a service-access token: both absent and client-spoofed identity headers reached `/api/session` as unauthenticated (401). Service access is not a visitor identity.

The new login shell supports ChatGPT OR email/password, not a second mandatory gate. Better Auth 1.7.9 owns password hashing, signed HttpOnly Secure SameSite=Lax cookies, and persistent D1 sessions. `BETTER_AUTH_SECRET` is a separate server-side Sites secret, never source or client data. Passwords require 12–128 characters. Only exact sign-in and sign-out framework endpoints are exposed; unrestricted signup, email changes, account linking, and framework profile updates are not exposed. All application routes require an active member mapped from the authenticated identity. Missing identity is 401; uninvited/inactive identity is 403. API state, provider settings, R2 attachment metadata and contents retain the same member owner scope. Same-origin writes require the Origin header; stale-tab user IDs are consistency checks only and never grant authority.

Owner-created invitations bind a normalized email to a 256-bit random bearer token, stored as SHA-256 only, expire after 48 hours, and are claimed once with an atomic D1 batch. No invitations are sent automatically. The owner explicitly creates and manually shares each link, which uses a fragment to avoid request URL logs; the client removes the fragment immediately. Password registration proves possession of the invite, **not mailbox ownership**, and remains emailVerified=false. ChatGPT redemption also matches the platform-authenticated email. Different provider identities are never merged merely because emails match; an explicit proof-of-both-identities linking flow is required to share a library. In Settings → Account → Login methods, an admitted ChatGPT user explicitly creates or proves the password identity for their authenticated email; an admitted password user signs in with ChatGPT and re-enters the current password before binding the displayed ChatGPT identity. Binding is same-origin, requires explicit confirmation, pins the candidate identity, preserves the existing member/workspace key and refuses to merge identities already assigned to another library. Invite tokens cannot link accounts.

Signup and login have persistent per-account and service-budget throttles. Expired rate entries are removed in bounded batches. Service budgets are deliberately conservative and can throttle all logins under a volumetric attack; they are not a replacement for edge abuse protection at larger scale. Partial credential registration without a successful invitation claim grants no workspace access; the user can log in and redeem a valid invitation later. No password reset or email-delivery provider is configured or implied.

Validation: `node --test test-auth.mjs test-login-ui.mjs test-ui.mjs test-v2.mjs test-providers.mjs test-metadata-ai.mjs`; `npx tsc --noEmit`; official Sites build. The auth tests use isolated Miniflare D1/R2 and mock identities only, never production grants. They cover one-time concurrent claims, revoked/expired invites, independent password login, cookies/logout, forged/unknown identity rejection, strict Origin, stale-tab writes, inactive memberships, attachment/provider isolation, and signup-claim failure recovery. Explicit linking tests verify both paths share the original library without role changes, wrong passwords/candidates/Origin are rejected, and existing libraries are never silently merged. `test-appearance.mjs` now covers the current system/light/dark theme rather than retired multi-layout controls.

## Attachment preview (v16)

PDF, PNG and JPEG attachments offer an in-app canvas preview alongside the existing download. The viewer fetches the unchanged attachment-only API with current credentials and the stale-account guard. Session, invitation and owner checks are unchanged. No attachment URLs are rendered as documents, no external viewer receives files, and no preview bytes enter AI requests.

Client gates check extension plus actual PDF/PNG/JPEG signatures, enforce a streamed 20 MB cap, validate raster dimensions (16 megapixels / 16384 pixels per axis), then use native raster decoding or pinned local PDF.js 6.4.299. PDF output uses canvas only; annotations, XFA, evaluation, WebAssembly and worker fetches are disabled. No scripting manager, text/annotation layer, forms or embedded links are instantiated. CMaps and standard fonts are shipped locally with the Apache-2.0 license. Rendering is limited to one page at a time, 500 PDF pages, 8 megapixels per canvas and a 30-second task timeout. Encrypted PDFs and unsupported/malformed formats remain downloadable. This is a bounded viewer, not a malware scanner; unusual PDFs may require download. PDF text selection and OCR are not included.

Close/Escape, switching items or views, detected session expiry, sign-out and page exit cancel pending work, destroy PDF workers, release decoded bitmaps and clear canvases. No object URLs are created. Failure and timeout are terminal for that preview instance. Zoom and page controls are available on small screens.

Validation: focused format/size/stream/cancellation/stale-account tests, actual local PDF.js rendering of a synthetic PDF, synthetic PNG decode and cleanup, plus the existing full suite and build. These are code, DOM-contract and local-engine tests, not browser visual verification. No real production attachments were accessed. `npm audit` before and after this addition reports the identical 30 advisories (1 critical, 21 high, 7 moderate, 1 low); none is attributed to pdfjs-dist or newly added packages. Existing framework/toolchain remediation needs a separate compatibility review, not an untested bulk upgrade. Official security references: https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html and https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq.
