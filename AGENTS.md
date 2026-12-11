# AGENTS.md

## 项目概述

KnowHow 是基于 Vinext（Vite + Next.js App Router）与 Cloudflare Workers 构建的个人研究资料库，使用 D1（Drizzle ORM）、R2、Better Auth 与 ESM、渐进 React 前端（`ui/`）。

## 常用命令

要求 Node.js >= 22.13.0：

```bash
npm run install:ci          # 按 package-lock.json 安装依赖
npm run dev                 # 启动开发服务器 (http://127.0.0.1:5173)
node scripts/seed-local.mjs # 初始化本地 D1 表并写入模拟账号 (seedy@sites.test)
npm run typecheck           # TypeScript 类型检查 (tsc --noEmit)
npm run lint                # ESLint 检查
npm run check:client        # 检查客户端引用边界
npm run check:frontend      # 构建后运行前端契约与 DOM 回归测试
npm run check:browser       # 运行浏览器端集成校验
npm run build               # 生产构建到 dist/
npm start                   # 使用 wrangler 本地运行构建产物
npm run db:generate         # 根据 db/schema.ts 生成 Drizzle 迁移
```

辅助服务与构建脚本：

```bash
node scripts/sync-ui.mjs          # 将 ui/ 同步到 public/ 与 lib/*-ui.ts（dev/build 自动执行）
npm run build:research-worker     # 构建研究任务 worker (.tmp/research-worker/function.mjs)
npm run build:collaboration       # 构建白板协同服务
npm run start:collaboration       # 使用 Bun 启动协同服务 (collab/server.mjs)
```

## 目录结构

| 路径 | 职责 |
|---|---|
| `app/` | Next.js 路由入口，`/api/*` 统一转发至 `lib/api.ts` |
| `lib/` | 后端业务逻辑、API 路由分发、鉴权、文献检索、AI 调用、工作区读写与白板服务 |
| `ui/` | ESM 前端：`main.js` 入口、`core/` 状态与 API、`features/` 懒加载视图、`components/` React 组件、`styles/` 样式；`app.js` 保留共享控制器 |
| `public/`、`lib/ui.ts`、`lib/login-ui.ts`、`lib/home-ui.ts` | 由 `scripts/sync-ui.mjs` 从 `ui/` 自动生成，勿直接手改生成产物 |
| `db/schema.ts`、`drizzle/` | D1 数据库表结构与 SQL 迁移文件 |
| `research-worker/` | 独立 Bun 研究对话生成任务执行器 |
| `collab/` | 基于 Bun/Workers 的白板实时协同服务 |
| `services/literature-agent/` | 可选的 Python/Docker 文献检索侧车（PaperQA2 + LangGraph） |
| `scripts/` | 构建、同步、环境检查与本地初始化脚本 |
| `tests/frontend/` | 前端契约与 DOM 回归测试 |
| `docs/` | 各模块设计与接口说明（索引见 `docs/README.md`） |

## 开发约定

1. **前端修改同步**：修改 `ui/` 下任何文件后，需通过 `node scripts/sync-ui.mjs`（或运行 `npm run dev` / `npm run build`）同步生成产物。
2. **数据库变更**：修改 `db/schema.ts` 后，运行 `npm run db:generate` 生成迁移并纳入 `drizzle/`。
3. **装配层边界**：仅 `lib/api.ts` 读取 Cloudflare `env`；业务模块通过参数接收 `db`、`fetch`、时钟等依赖，便于复用与隔离。
4. **并发与状态一致性**：工作区写入使用 `revision` 乐观并发校验与 `lib/workspace-operations.mjs` 租约锁；附件、AI 结果、检索进度与候选区证据以服务端持久化状态为准。
5. **代码检查**：提交前确保 `npm run typecheck`、`npm run check:client` 与 `npm run build` 通过。
