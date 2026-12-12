# KnowHow · 个人研究资料库

邀请制的个人研究资料库，集文献管理、多源学术检索、AI 研究对话、PDF 证据摘录、研究白板、Markdown 笔记与研究项目工作流于一体。

- **技术栈**：Vinext（Vite + Next.js 路由）+ Cloudflare Workers，D1 / R2，Drizzle ORM，Better Auth。
- **前端**：`ui/` 下的 ESM + 渐进 React 19 组件，集成 `pdfjs-dist` 与 `@excalidraw/excalidraw`。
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

参考 [.env.example](.env.example)，本地可配置在被忽略的 `.env*` 文件中：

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
| `ui/` | 前端源码（`main.js`、`app.js`、`core/`、`features/`、`components/`、`styles/`、`whiteboard/`） |
| `lib/ui.ts`、`lib/login-ui.ts`、`lib/home-ui.ts`、`public/` | 由 `scripts/sync-ui.mjs` 从 `ui/` 生成 |
| `db/schema.ts`、`drizzle/` | D1 表结构与 SQL 迁移 |
| `research-worker/` | 独立 Bun 研究任务执行服务 |
| `collab/` | 白板协同服务 |
| `services/literature-agent/` | 可选文献检索智能体服务 |
| `scripts/`、`build/` | Vite/Workers 构建、UI 同步、本地初始化脚本 |
| `tests/frontend/` | 前端契约与 DOM 回归测试 |
| `docs/` | 各子系统设计与接口文档（索引见 [docs/README.md](docs/README.md)） |

## 核心功能

- **文献资料库与检索**：支持按 DOI / PMID / ISBN / arXiv 识别录入、PDF 首页元数据识别、多级合集分类、拖拽归档与回收站管理；集成 PubMed、Europe PMC、arXiv、Crossref、OpenAlex 多源检索，候选区去重并由用户确认入库。
- **前沿简报与订阅**：支持领域期刊追踪（含中科院分区与 JCR 指标）、单篇公开公众号文章导入、HTTPS RSS/Atom 订阅，以及基于 `POST /api/cron/bulletin` 的每日定时同步。
- **AI 解析与研究对话**：支持自定义 OpenAI 兼容模型（AES-256-GCM 加密存储密钥）、单篇文献解析、多轮研究对话与持久生成任务（支持分支切换、SSE 增量输出、中断恢复与原文引用定位）。
- **PDF 阅读与笔记** 支持在 PDF.js 阅读器中按全文、本页或选文连续提问，播放分步讲解，将回答和摘录存为笔记或把选文关联到研究项目。
- **研究项目与白板**：项目支持总览、研究问题、资料、任务及证据分类记录，支持 Markdown/JSON 导出；集成 Excalidraw 白板、JSON Canvas 导入导出与实时协同。
- **Markdown 笔记与内置浏览器**：提供类 Typora 的所见即所得笔记模式（`Alt+6`），支持大纲、块级源码编辑与自动保存；内置受控沙箱浏览器用于网页检索与阅读。

## 开发约定

- 修改 `ui/` 后运行 `node scripts/sync-ui.mjs`（`dev` / `build` 会自动执行）。
- 修改 `db/schema.ts` 后运行 `npm run db:generate` 生成新迁移。
- 架构与工程约定见 [ARCHITECTURE.md](ARCHITECTURE.md) 与 [AGENTS.md](AGENTS.md)，其余专题文档见 [docs/README.md](docs/README.md)。

### 首页公开地址

构建时可设置 `KNOWHOW_PUBLIC_ORIGIN=https://your-domain.example`，为首页 canonical 和分享图片生成绝对地址。值只包含 HTTP(S) 协议、主机和可选端口，不包含路径、查询参数或凭据。未设置时使用 `/home` 与 `/home-social-studio.jpg?v=1`，正式部署建议配置公开域名。

品牌样式源文件为 `ui/knowhow-brand.css`；构建会生成 `public/knowhow-brand.css` 并更新首页、登录页与工作台的资源版本。
