# KnowHow · 个人研究资料库

邀请制的个人研究资料库，集文献管理、多源学术检索、AI 研究对话、PDF 证据摘录、研究白板、Markdown 笔记与研究项目工作流于一体。

- **技术栈**：Vinext（Vite + Next.js 路由）+ Cloudflare Workers，D1 / R2，Drizzle ORM，Better Auth。
- **前端**：`ui/` 下的原生 JavaScript 与 CSS，集成 `pdfjs-dist` 与 `@excalidraw/excalidraw`。
- **扩展服务**：`research-worker/`（持久研究对话生成任务执行器）、`collab/`（白板实时协同服务）、`services/literature-agent/`（可选 PaperQA2 / LangGraph 检索侧车）。

## 快速开始

需要 Node.js >= 22.13.0。

```bash
npm run install:ci          # 按 package-lock.json 安装依赖
npm run dev                 # 启动开发服务器 (http://127.0.0.1:5173)
npm run typecheck           # TypeScript 类型检查
npm run build               # 生产构建到 dist/
npm start                   # 使用 wrangler 本地运行构建产物
```

### 本地登录

开发服务器在 `127.0.0.1` 下内置模拟身份 `seedy@sites.test`。首次运行需先启动一次生成 `.wrangler/state`，再初始化表结构与本地成员：

```bash
npm run dev
node scripts/seed-local.mjs
```

随后访问 `http://127.0.0.1:5173/signin-with-chatgpt?return_to=%2F` 即可登录。

### 环境变量

本地可配置在被忽略的 `.env*` 文件中：

- `BETTER_AUTH_SECRET`（>= 32 字符）：启用邮箱密码登录。
- `PKM_PROVIDER_ENCRYPTION_KEY`（64 位 hex）：用于加密保存 AI 服务的 API Key。
- `OPENALEX_API_KEY`：OpenAlex 文献检索的服务端密钥；未配置时 Worker 跳过 OpenAlex。
- `BULLETIN_CRON_SECRET`：用于鉴权 `POST /api/cron/bulletin` 每日简报定时同步（配合 `.github/workflows/bulletin-cron.yml` 的 `BULLETIN_URL` 与 `BULLETIN_CRON_SECRET`）。
- `LITERATURE_AGENT_URL` / `LITERATURE_AGENT_TOKEN`：可选文献检索智能体侧车地址与凭据。
- `RESEARCH_BRIDGE_KEY` / `RESEARCH_JOBS_ENABLED`：持久研究对话任务 worker 桥接密钥与开关。

## 目录结构

| 路径 | 说明 |
|---|---|
| `app/` | 页面与 API 路由入口（`/api/*` 转发至 `lib/api.ts`） |
| `lib/` | 后端业务逻辑、鉴权、文献检索/去重、AI 服务配置与调用、研究对话、白板与工作区并发控制 |
| `ui/` | 前端源码（`app.js`、`projects.js`、`whiteboard.js`、`style.css` 等） |
| `lib/ui.ts`、`lib/login-ui.ts`、`lib/home-ui.ts`、`public/` | 由 `scripts/sync-ui.mjs` 从 `ui/` 生成 |
| `db/schema.ts`、`drizzle/` | D1 表结构与 SQL 迁移 |
| `research-worker/` | 独立 Bun 研究任务执行服务 |
| `collab/` | 白板协同服务 |
| `services/literature-agent/` | 可选文献检索智能体服务 |
| `scripts/`、`build/` | Vite/Workers 构建、UI 同步、本地初始化脚本 |
| `docs/` | 各子系统设计与接口文档 |

## 核心功能

- **文献资料库与检索**：支持按 DOI / PMID / ISBN / arXiv 识别录入、PDF 首页元数据识别、多级合集分类、拖拽归档与回收站管理；集成 PubMed、Europe PMC、arXiv、Crossref、OpenAlex 多源检索，候选区去重并由用户确认入库。
- **前沿简报与订阅**：支持领域期刊追踪（含中科院分区与 JCR 指标）、单篇公开公众号文章导入、HTTPS RSS/Atom 订阅，以及基于 `POST /api/cron/bulletin` 的每日定时同步。
- **AI 解析与研究对话**：支持自定义 OpenAI 兼容模型（AES-256-GCM 加密存储密钥）、单篇文献解析、多轮研究对话与持久生成任务（支持分支切换、SSE 增量输出、中断恢复与原文引用定位）。
- **PDF 阅读与证据图谱**：内置 PDF.js 渲染与浮动预览窗口，支持高分屏适配、摘录高亮、阅读助手及与研究项目、证据图谱联动。
- **研究项目与白板**：项目支持总览、研究问题、资料、任务及证据分类记录，支持 Markdown/JSON 导出；集成 Excalidraw 白板、JSON Canvas 导入导出与实时协同。
- **Markdown 笔记与内置浏览器**：提供类 Typora 的所见即所得笔记模式（`Alt+6`），支持大纲、块级源码编辑与自动保存；内置受控沙箱浏览器用于网页检索与阅读。

## 开发约定

- 修改 `ui/` 后运行 `node scripts/sync-ui.mjs`（`dev` / `build` 会自动执行）。
- 修改 `db/schema.ts` 后运行 `npm run db:generate` 生成新迁移。
- 架构与接口细节见 [ARCHITECTURE.md](ARCHITECTURE.md)。

### 首页公开地址

构建时可设置 `KNOWHOW_PUBLIC_ORIGIN=https://your-domain.example`，为首页 canonical 和分享图片生成绝对地址。值只包含 HTTP(S) 协议、主机和可选端口，不包含路径、查询参数或凭据。未设置时使用 `/home` 与 `/home-social-studio.jpg?v=1`，以便预览沿用当前站点；正式部署建议配置公开域名，方便分享平台抓取图片。

品牌样式源文件为 `ui/knowhow-brand.css`；构建会生成 `public/knowhow-brand.css` 并更新首页、登录页与工作台的资源版本。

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

## 研究项目工作流

项目包含总览、研究问题、资料和任务四个页面。证据按结论标记支持、反对、补充背景或待分类，并保留经服务端核对的来源摘录快照。任务可设置状态与截止日期，文献阅读状态按项目手动记录，项目对话上下文由服务端从当前账号资料组装。

已实现：证据分析与人工置信度、画布引用节点同步、研究成果与综述提纲版本保存，以及 Markdown/JSON 导出。格式、并发保存、兼容约束与验证方式见 [研究项目工作流](docs/research-project-workflow.md)，运行 `npm run test:projects` 验证契约与保存逻辑。AI 自动证据分析与成果输出属于后续阶段。
