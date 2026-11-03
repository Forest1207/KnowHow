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

## Embedded page reader

A standalone fourth left-rail browser mode opens HTTPS pages in one separate popup window (not an iframe), so sites that forbid embedding, such as Notion, still load and stay fully interactive, including sign-in. Bare domain/path input is normalized to HTTPS; explicit non-HTTPS schemes remain rejected. The popup is opened as about:blank with `opener` cut before navigation, and the workspace CSP sets `frame-src 'none'`. The browser bar keeps an application-owned history of submitted addresses (bounded to 100); back, forward and reload send the popup to those addresses, and the ⋯ menu offers reload, copy URL, open in a new tab and close. All addresses stay in memory only, never in workspace JSON, browser storage, app URLs, analytics or logs; the popup closes on sign-out, session expiry and page exit. A desktop build with an embedded webview is planned to show pages inside the window (see ARCHITECTURE.md).

Frames use `sandbox="allow-scripts allow-forms"` without same-origin, popups, top navigation or downloads; `referrerpolicy="no-referrer"`; an explicit denial of sensitive browser capabilities; and progressive `credentialless` support. Opaque sandbox origins remain in force after redirects, including redirects back to this app. The input rejects credentials, non-HTTPS URLs, this app's origin and IP/local hostnames. Browser protections still govern embedded page redirects and subresources. `credentialless` is not supported everywhere and is not a universal no-cookie guarantee. Login/storage-dependent sites may not work; the fallback opens the submitted address in a new tab with noopener/noreferrer. The app does not forward workspace data, API keys or application-added authentication headers to embedded pages; browser-managed cookies follow browser policies. The hostname filter is not DNS validation or a guarantee of public-network isolation.

Only authenticated workspace HTML permits HTTPS frames in its CSP; the public/login shell retains `frame-src 'none'`. Other CSP and access checks are unchanged. Target `X-Frame-Options` and `frame-ancestors` restrictions are respected. Frame load/error events cannot reliably identify successful display, so the UI makes no success claim. References: [MDN iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe), [MDN frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors).

## PDF metadata lookup

A PDF attachment exposes **检索文献信息** in an item's attachment list. Uploading a PDF starts the same lookup automatically; the result still requires an explicit **填入资料**. On request, the server reads at most the first three pages, takes the PDF's embedded title when present, otherwise a conservative first-page title guess, and prefers a visible DOI. It then makes one bounded Crossref `/works` request under the shared rate gate and returns at most five candidates. Choosing **填入资料** applies only fields Crossref returned; notes, tags, collections, versions and attachment references are untouched. The lookup never stores the PDF bytes or extracted text, and it does not use a model.

## Attachment viewer

Attachment previews open as a macOS-style floating window with traffic lights: red closes the reader, yellow returns to the library, and green toggles full screen. PDFs render page by page to a canvas; images render on a canvas from decoded pixels. Bytes are never given a document URL.

