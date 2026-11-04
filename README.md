# 知域 · 个人研究资料库

邀请制的个人研究资料库。条目、笔记、标签、合集、知识主题与关系图谱存在 D1，附件存在 R2；文献检索从 PubMed、Europe PMC、Crossref 取元数据，先进入候选区，由用户逐篇确认后入库。可选接入用户自己配置的 OpenAI 兼容模型做单篇解析。

技术栈：Vinext（Vite 上的 Next.js 路由）+ Cloudflare Workers，D1 / R2，Drizzle ORM，Better Auth。前端是 `ui/` 下的原生 JavaScript，没有前端框架。

## 运行

需要 Node ≥ 22.13。

```bash
npm run install:ci     # 按 package-lock.json 安装
npm run dev            # 开发服务器 http://127.0.0.1:5173
npm test               # 全部 test-*.mjs，本地 Miniflare D1/R2
npx tsc --noEmit       # 类型检查
npm run build          # 生产构建到 dist/
npm start              # 用 wrangler 本地运行构建产物
```

### 本地登录

开发服务器内置一个本地模拟身份 `seedy@sites.test`（只对 127.0.0.1 生效）。打开 `http://127.0.0.1:5173/signin-with-chatgpt?return_to=%2F` 即以该身份登录。首次运行时本地 D1 是空的，需要建表并把这个身份登记为成员：

```bash
npm run dev            # 先启动一次，生成 .wrangler/state
node scripts/seed-local.mjs
```

### 环境密钥

- `BETTER_AUTH_SECRET`（≥ 32 字符）：启用邮箱密码登录。缺省时只有平台身份登录。
- `PKM_PROVIDER_ENCRYPTION_KEY`（64 位 hex）：加密保存 AI 服务的 API Key。缺省时不能保存 AI 配置。

本地可写在被忽略的 `.env*` 文件里，不要提交。

## 目录

| 路径 | 内容 |
|---|---|
| `app/` | 路由：`/` 返回首页、登录页或工作台；`/api/*` 交给 `lib/api.ts` |
| `lib/api.ts` | API 装配：鉴权、请求体限制、路由分发、工作区读写 |
| `lib/auth*.ts` | 身份、成员、邀请、登录方式关联、Origin 校验 |
| `lib/pkm.mjs` | 工作区 schema v2、校验、DOI 去重 |
| `lib/research-*.mjs` | 多源检索计划、执行、去重；临时检索会话 |
| `lib/crossref*.mjs`、`discovery.mjs`、`library-admission.mjs`、`literature-evidence.mjs` | 订阅式 Crossref 检索、候选区、入库、索引证据 |
| `lib/providers.mjs`、`ai-*.mjs`、`attachment-inspect.mjs` | AI 服务配置与调用、提示模板、请求模板、附件证据 |
| `lib/workspace-operations.mjs` | 写操作租约与版本号 |
| `ui/` | 前端源码 |
| `lib/ui.ts`、`lib/login-ui.ts`、`lib/home-ui.ts`、`public/*` | `scripts/sync-ui.mjs` 从 `ui/` 生成，不要手改 |
| `db/schema.ts`、`drizzle/` | 表结构与迁移 |
| `build/`、`scripts/` | Vite/Workers 插件、安装与构建脚本、按影响选测 |

架构与接口约定见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 开发约定

- 改了 `ui/` 后运行 `node scripts/sync-ui.mjs`（`dev`/`build` 会自动执行）。
- 改了 `db/schema.ts` 后运行 `npm run db:generate` 生成新迁移；已有迁移不再修改。
- `npm run test:affected` 按改动文件选择测试，`-- --dry-run` 只预览。

## Markdown notes

A notes mode (Alt+6) works like Typora: a Files/Outline sidebar, one rendered page where the clicked block reveals its Markdown source, and a status bar with source mode, save state and word count. Notes are stored as plain Markdown in the workspace (`notes`), autosave after a short pause and never overwrite a version changed in another tab.

## Built-in browser

The browser rail mode first tries to show a submitted HTTPS address inside the workspace, and **在新窗口打开** opens it in a separate popup instead. Bare domain/path input is normalized to HTTPS. Before embedding, the server checks only the page's response headers (`GET /api/web/frame`): no cookies are sent, the body is discarded unread, and every redirect hop is re-validated against public DNS. Pages sent with `X-Frame-Options`, or with a CSP `frame-ancestors` that excludes this site, open in the popup automatically; private addresses are refused. Embedded pages run in a sandboxed iframe that cannot navigate the workspace itself. The workspace CSP allows `frame-src https:` only. The popup starts as a blank browsing context with its opener cut before navigation, and only that retained handle is reused.

The application-owned address list is bounded to 100 entries and kept only in page memory; it is not the frame's or popup's internal history or current URL. The app does not persist these addresses to workspace JSON, browser storage or logs, nor forward workspace data or API keys. Embedded pages and the separate window use ordinary browser cookies, history and permission policies; some sites restrict sign-in inside frames, in which case use the popup. No security headers are stripped and page content is never proxied.

Closing the reader, confirmed sign-out, session expiry or page exit attempts to close the retained window and clears app history. Cross-origin isolation policies such as COOP can sever the window handle, so closing or controlling an already-open window is best effort. A separate desktop webview architecture is described in ARCHITECTURE.md, not implemented by this web release.

## PDF metadata lookup

A PDF attachment exposes **检索文献信息** in an item's attachment list. Uploading a PDF starts the same lookup automatically; the result still requires an explicit **填入资料**. On request, the server reads at most the first three pages, takes the PDF's embedded title when present, otherwise a conservative first-page title guess, and prefers an exact identifier: DOI via Crossref, arXiv ID via arXiv, PMID/PMCID via Europe PMC. Identifier queries return only the exactly matching record. Without an identifier it falls back to a Crossref title search and keeps only titles above a conservative similarity threshold. When it cannot establish a confident match it returns no candidates and a reason instead of a guess. Choosing **填入资料** applies only returned fields; notes, tags, collections, versions and attachment references are untouched. The lookup never stores the PDF bytes or extracted text, and it does not use a model.

## Attachment viewer

Attachment previews open as a macOS-style floating window with traffic lights: red closes the reader, yellow returns to the library, and green toggles full screen. PDFs render page by page to a canvas; images render on a canvas from decoded pixels. Bytes are never given a document URL.


## Library menus

The library provides a full manual item-type menu, identifier lookup, real file uploads and HTTP(S) link records, and nested collections (up to eight levels). Identifier lookup is requested explicitly from the toolbar: DOI uses Crossref, PMID uses PubMed, ISBN uses OpenLibrary, and arXiv uses its official API. Provider results must match the supplied identifier. Missing abstracts are filled from Europe PMC or OpenAlex. A result marked open access is saved together with its PDF when a safe direct download is available: arXiv, PLoS, and PMC through the PMC Open Access AWS bucket, plus other sources when Europe PMC or OpenAlex expose an OA PDF; otherwise the item is saved without an attachment. Publisher bot protection can still reject a publisher-page download with HTTP 403; the candidate keeps a 打开 PDF link for a browser download and the item accepts a manual upload. Set `OPENALEX_API_KEY` in the Worker environment to lift OpenAlex rate limits; without it, Europe PMC still supplies biomedical abstracts. ADS is recognized but requires configured credentials. Browser-local filesystem links are not supported; the file menu offers uploads and actual web links instead. Linked web attachments are not downloaded or sent for AI extraction. Reference lists are fetched on demand from Europe PMC (PubMed records) or Crossref, with client-side search and RIS export. Journal metrics combine OpenAlex citation counts with CAS partitions and JCR impact factors fetched at runtime from the GPL-3.0 ShowJCR mirrors; the ranking CSVs are not bundled. `IF` only labels the JCR impact factor; CAS values are partitions, not impact factors.

Collection copy duplicates hierarchy and memberships, not items or stored files. Deleting a collection preserves its items. Deleting a collection with items removes exclusively contained records; items shared with another collection are retained and the confirmation gives their count. These actions follow the existing workspace record-removal behavior and do not claim secure erasure of backing storage. No user records are changed merely by installing this version.
Library rows can be dragged in the sidebar. Dropping an item on a collection files it there (Shift moves it out of the current collection); dropping it on **我的文库** unfiles it from the current collection. Collections can be dragged onto another collection or the root to change their parent. An attachment can be dragged onto another item. Items dropped on **回收站** (or removed with Delete) are hidden from the library, topics and search until restored; **彻底删除** and **清空回收站** remove the selected trashed records and their unshared stored attachments after confirmation. Shared attachments remain available to surviving records. Attachment cleanup is resumable: pending files cannot be downloaded, and the trash context menu offers a retry if storage cleanup is incomplete. Right-click a record or attachment for its supported actions; right-click **回收站** or blank space in its list to empty it. The menus also open with Shift+F10 or the Menu key, support arrow-key navigation, and return focus with Escape. Destructive actions retain their confirmation; there are no separate trash action bars. Other collection-removal behavior remains unchanged.
Attachment upload uses a Finder-like **最近使用** panel: recent library attachments are listed with name, kind and date; selecting one opens it, while the **+** button or a drop adds a new local file. The operating system's file chooser still appears after **+**, because a web page cannot restyle it.
