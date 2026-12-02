# KnowHow · 个人研究资料库

邀请制的个人研究资料库。条目、笔记、标签、合集、知识主题与关系图谱存在 D1，附件存在 R2；文献检索从 PubMed、Europe PMC、arXiv、Crossref、OpenAlex 取元数据，先进入候选区，由用户逐篇确认后入库。可选接入用户自己配置的 OpenAI 兼容模型做单篇解析。

技术栈：Vinext（Vite 上的 Next.js 路由）+ Cloudflare Workers，D1 / R2，Drizzle ORM，Better Auth。前端是 `ui/` 下的原生 JavaScript，没有前端框架。

## 运行

需要 Node ≥ 22.13。

```bash
npm run install:ci     # 按 package-lock.json 安装
npm run dev            # 开发服务器 http://127.0.0.1:5173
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
- `OPENALEX_API_KEY`：OpenAlex 文献检索使用的服务端密钥；Worker 与可选的 Railway literature-agent 分别配置，不放入浏览器或源码。Worker 缺省时跳过 OpenAlex，Railway 仅尝试一次匿名检索；其他来源照常执行。

本地可写在被忽略的 `.env*` 文件里。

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
| `lib/ui.ts`、`lib/login-ui.ts`、`lib/home-ui.ts`、`public/*` | `scripts/sync-ui.mjs` 从 `ui/` 生成 |
| `db/schema.ts`、`drizzle/` | 表结构与迁移 |
| `build/`、`scripts/` | Vite/Workers 插件、安装与构建脚本 |

架构与接口约定见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 开发约定

- 改了 `ui/` 后运行 `node scripts/sync-ui.mjs`（`dev`/`build` 会自动执行）。
- 改了 `db/schema.ts` 后运行 `npm run db:generate` 生成新迁移。

## Markdown notes

A notes mode (Alt+6) works like Typora: a Files/Outline sidebar, one rendered page where the clicked block reveals its Markdown source, and a status bar with source mode, save state and word count. Notes are stored as plain Markdown in the workspace (`notes`) and autosave after a short pause.

## Built-in browser

The browser rail mode shows a submitted HTTPS address inside the workspace; **在新窗口打开** opens it in a separate popup. Before embedding, `GET /api/web/frame` reads the page's response headers. Pages sent with `X-Frame-Options`, or with a CSP `frame-ancestors` that excludes this site, open in the popup. Embedded pages run in a sandboxed iframe. The address history is kept in page memory, up to 100 entries.

## PDF metadata lookup

A PDF attachment exposes **检索文献信息** in an item's attachment list, and uploading a PDF runs the same lookup. The server reads the first three pages, takes the embedded or first-page title, and looks up identifiers: DOI via Crossref, arXiv ID via arXiv, PMID/PMCID via Europe PMC, otherwise a Crossref title search. **填入资料** applies the returned fields.

## Attachment viewer

Attachment previews open as a macOS-style floating window: red closes the reader, yellow returns to the library, green toggles full screen. PDFs and images render to a canvas.

## Library menus

The library provides a manual item-type menu, identifier lookup, file uploads, HTTP(S) link records, and nested collections (up to eight levels). Identifier lookup: DOI via Crossref, PMID via PubMed, ISBN via OpenLibrary, arXiv via its API. Missing abstracts are filled from Europe PMC or OpenAlex. Open-access results are saved with their PDF when a direct download is available (arXiv, PLoS, PMC, or OA links from Europe PMC/OpenAlex). Set `OPENALEX_API_KEY` in the Worker environment to lift OpenAlex rate limits. Reference lists come from Europe PMC or Crossref, sorted by Europe PMC citation counts, with multi-word search and RIS export; clicking a reference opens a card with authors, journal, abstract and citation count, and **加入文库** adds it. Journal metrics combine OpenAlex citation counts with CAS partitions and JCR impact factors from the ShowJCR mirrors. Journal tracking has field presets (CNS, bioinformatics, medical AI, computer science) and fetches latest Crossref articles; candidates can be added with a field tag. The 公众号 tab imports a single public `mp.weixin.qq.com` article as Markdown, adds a link attachment, and tags it with the selected field; account history and logged-in scraping are not supported. An HTTPS RSS/Atom subscription (for example a self-hosted We-MP-RSS feed) can be previewed and its entries imported one by one.

Collection copy duplicates hierarchy and memberships. Deleting a collection keeps its items; deleting it with items removes records found only in that collection.

Library rows can be dragged in the sidebar. Dropping an item on a collection files it there (Shift moves it); dropping it on **我的文库** unfiles it. Collections can be dragged onto another collection or the root. An attachment can be dragged onto another item. Items dropped on **回收站** (or removed with Delete) are hidden until restored; **彻底删除** and **清空回收站** remove them with their unshared attachments. Right-click records, attachments or **回收站** for their actions; the menus also open with Shift+F10 or the Menu key.

Attachment upload uses a Finder-like **最近使用** panel: selecting a recent attachment opens it, and **+** or a drop adds a local file.

附件菜单的“移到回收站”保留文件，恢复后作为独立文件，可通过“更改所属条目”归档。回收站中的“彻底删除”与“清空回收站”才清理未共用的附件。

## Daily bulletin

The 公众号 / 前沿简报 settings are stored in `state.autoBulletin` (field, days, enabled, RSS sources). `POST /api/cron/bulletin` runs a server-side daily sync for every workspace with `autoBulletin.enabled`: it fetches the configured field's Crossref journals and up to three RSS sources, adds new items with field tags, and updates the workspace with CAS.

Set `BULLETIN_CRON_SECRET` in the Worker environment. The included `.github/workflows/bulletin-cron.yml` calls the endpoint daily at 22:00 UTC (07:00 Asia/Tokyo); configure repository secrets `BULLETIN_URL` (deployment origin) and `BULLETIN_CRON_SECRET`. Any external scheduler can call the same endpoint with `Authorization: Bearer <secret>`. Without the secret the endpoint returns 503.

## 研究项目工作流（第一期）

项目支持总览、研究问题、资料和任务四个页面。证据按具体结论分别标记支持、反对、补充背景或待分类，并保留经服务端核对的来源摘录快照。任务可设置状态与截止日期，文献阅读状态按项目手动记录。项目对话的上下文由服务端从当前账号资料组装。

项目格式、并发保存、兼容约束与验证方式见 [研究项目工作流说明](docs/research-project-workflow.md)。运行 `npm run test:projects` 验证契约与保存逻辑。AI 自动证据分析、置信度、画布引用和成果输出属于后续阶段。

研究项目后续工作流已加入证据分析与人工置信度、画布引用节点同步、研究成果与综述提纲版本保存，以及 Markdown/JSON 导出。详细行为、数据保护与验证方式见 [研究项目工作流](docs/research-project-workflow.md)。
