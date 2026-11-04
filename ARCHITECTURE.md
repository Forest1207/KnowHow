# 架构与接口约定

## 请求链路

`app/api/[...path]/route.ts` → `lib/api.ts` 的 `handle(Request)`：先走 `authRoutes`（登录、邀请、账号关联），再解析成员身份，按路径分发到各业务模块。只有装配层读取 Cloudflare `env`，业务模块通过参数拿到 `db`、`fetch`、时钟等依赖。

## 身份与权限

- 身份来源：Better Auth 邮箱密码会话（cookie 前缀 `pkm`），或平台注入的 `oai-authenticated-user-*` 请求头。
- `identities` 表把身份映射到 `members`；所有业务数据按 member id 隔离。无身份返回 401，未受邀或停用返回 403。
- 写请求要求 `Origin` 与站点同源。前端携带 `x-pkm-user`，与当前成员不一致时返回 409。
- 邀请：owner 创建，token 只存 SHA-256，48 小时有效，原子批量写入保证只能领取一次。

## 工作区数据

- 每个成员一份 schema v2 JSON（`workspaces` 表）：`topics`、`edges`、`items`、`collections`、`subscriptions`、`runs`、`discovery.candidates`，以及可选的 `notes`（Markdown 笔记：只有 `id`、`body`、`createdAt`、`updatedAt` 四个字段，最多 2000 篇，单篇正文 200 000 字符）。
- 写入使用乐观并发：请求带 `revision`，不一致返回 409。`workspace-operations.mjs` 在读取请求体前取得租约，用 epoch 拒绝失效的写入。
- `PUT /api/state` 中的附件引用、AI 结果与历史、检索进度、候选及其证据以服务器为准。
- 附件：R2 对象按成员隔离，单文件 20 MB。PDF/PNG/JPEG 在浏览器内用 PDF.js 或原生解码预览，只画到 canvas。

## 文献检索

有两条独立的检索链。

**多源检索（`/api/research/*`）**：问题与概念块 → 检索计划 → PubMed / Europe PMC / Crossref 固定 HTTP 地址 → DOI/PMID 规范化去重 → 临时会话（`research_sessions` 表，每人最多 30 个，单个 1 MiB，7 天过期）→ 用户逐篇确认 Article/Review 后入库。单个来源失败单独报告。

**订阅式 Crossref 检索（`/api/search`、`/api/discovery/*`）**：
- `crossref.mjs`：固定时间窗口 + cursor 分页，每次点击最多 3 页 × 100 条。每页结果和检查点在同一次 CAS 写入中提交；只有窗口完成才推进水位，下一次与上次重叠 2 天。
- `crossref-gate.mjs`：D1 上的全局闸门，所有 isolate 共享，最多 1 个在途请求、间隔 ≥ 1 秒，遵守 Retry-After。Europe PMC / PubMed 补充证据也走这个闸门。
- 候选区：最多 500 条 / 2 MiB，满额时中止当前页并报错。
- `POST /api/discovery/import`、`/dismiss`：1–100 个候选 ID；已有 DOI 或规范化标题跳过；服务器从已存候选生成条目。
- `POST /api/discovery/enrich`：每次 1–5 篇，按 DOI 查 Europe PMC / PubMed，只补空缺摘要并记录 `abstractSource`。
- `POST /api/discovery/confirm-type`：记录用户的 Article/Review 确认；`article_review` 策略下未确认的候选不能入库。

## AI 服务

- 配置存 `ai_providers` 表，API Key 用 `PKM_PROVIDER_ENCRYPTION_KEY` 做 AES-256-GCM 加密，响应里只返回 `hasKey`。
- 只有用户明确确认的测试或单篇解析才调用模型。端点必须是 HTTPS 公网域名；调用前检查 DNS，45 秒超时，同一服务 15 秒节流。
- `ai-template.mjs`：可编辑的任务说明；`ai-request-template.mjs`：受限 cURL 形式的请求模板，变量为 `{{endpoint}}`、`{{api_key}}`、`{{model}}`、`{{system}}`、`{{content}}`、`{{thinking}}`。预览和实际发送使用同一个编译器，提交时校验模板哈希。
- 模型输入是条目元数据和附件文本。

## 前端

- `ui/app.js` 是单个经典脚本，持有全局 `state`、`revision`、`busy`、当前视图和选中项。视图名写入 URL hash。
- `scripts/sync-ui.mjs` 把 `ui/` 复制到 `public/`，为 `app.js` 生成带内容哈希的文件名，并把 HTML 写进 `lib/ui.ts` 等模块。新增浏览器文件需要加入复制列表。
- 主题等外观偏好存 localStorage。
- 样式：`ui/style.css` 开头的 `:root` 是设计变量（颜色、字体、字号、字重、圆角、阴影、布局宽度），深色主题只覆盖颜色变量；其后按页面分段。改整体风格先改变量。`ui/login.css` 有自己的一组变量。

## 资料库拖拽与回收站

- 条目带可选的 `deletedAt`（ISO 时间）即在回收站中。`liveItems()` 过滤掉它们，资料库列表、知识域、搜索、标签和计数都只用未删除条目；侧栏“回收站”是虚拟分类 `:trash`。恢复即清除 `deletedAt`，彻底删除才从 state 中移除条目。
- 拖拽规则集中在 `libraryDropAction`：条目拖到分类为归类（Shift 为移动），拖到“我的文库”为移出当前分类，拖到回收站为删除；回收站里的条目拖回分类或根即恢复。分类拖拽走 `collectionCommand('move')`，拒绝移到自身子树。条目和分类的改动都走现有的 `mutate` / 分类接口，带版本号校验。
- 撤销记录绑定保存后的版本号与账户；连续撤销逐步重绑定版本。其他写入改变版本或保存结果不确定时，旧记录失效。`PUT /api/state` 拒绝省略仍含附件的条目。
- 剪切只记录原条目和来源分类，粘贴时移动原条目，保留 ID、附件、元数据与其他分类关联。复制仍生成不含附件的元数据副本。
- 附件删除走 `POST /api/attachments/delete`：在同一 D1 事务内更新附件归属与工作区。附件成为回收站中的独立文件；原本就是单附件独立文件的条目保留原 ID 与元数据。共享附件归属保留给存活条目。恢复后是独立文件，可更改所属条目。
- 附件换条目走 `POST /api/attachments/move`：服务端校验版本号与两端条目，更新 D1 `attachments.item_id`（条件含原条目，影响行数须为 1），再写 state；写入失败时回滚这一行。链接附件只改 state。

## 笔记（Markdown）

- 独立的笔记模式（图标栏 Alt+6），界面参照 Typora：侧栏分“文件 / 大纲”两页，正文是一整页渲染后的 Markdown，底部状态栏有源代码模式开关、保存状态和字数。大纲按标题层级缩进、可折叠，当前标题加粗。正文右键菜单仿照 Typora，提供剪切/复制/粘贴、段落类型（标题、引用、列表、代码块）、行内格式和插入（表格、代码块、公式、分隔线）；文件列表右键提供打开、副本、导出与删除。
- 正文以 Markdown 原文保存。点击某一块时，这一块就地显示 Markdown 源码供编辑，离开后重新渲染；源代码模式编辑整篇原文。
- 渲染生成 DOM 节点；链接用 Ctrl/⌘ + 点击打开，图片显示为链接。
- 停止输入 0.8 秒后自动保存当前笔记。云端版本被其他页面改过或删除时，让用户选择“保留我的版本”或“载入云端版本”。

## 内置浏览器

- 提交网址后，前端请求 `GET /api/web/frame?url=…`，服务端读取响应头判断能否嵌入：每一跳重定向重新校验 HTTPS 与公网 DNS，最多 5 跳，6 秒超时。`X-Frame-Options` 存在，或 CSP `frame-ancestors` 不含本站，就改用新窗口；解析到非公网地址的拒绝。
- 可嵌入时用 `sandbox` iframe（不含 `allow-top-navigation`），`referrerpolicy=no-referrer`；工作台 CSP 为 `frame-src https:`。新窗口先打开 `about:blank` 并置 `opener=null`，再跳转。
- 顶栏：后退、前进、重新加载、地址栏、在新窗口打开、⋯ 菜单（重新加载、复制 URL、在新窗口打开、在新标签页打开、关闭网页）。地址列表保存在页面内存，最多 100 条。
- 桌面版（后续）：用内嵌 webview 在应用窗口内显示网页，地址栏和菜单沿用网页版。

## 测试

- `npm test` 运行全部 `test-*.mjs`。API 测试使用本地 Miniflare D1/R2；外部服务和模型都用模拟响应。UI 测试用 `vm` 加载 `ui/app.js` 并在假 DOM 上检查行为。
- `scripts/test-impact-map.mjs` 把文件路径映射到测试；共享入口（`api.ts`、`pkm.mjs`、鉴权、存储、依赖）改动时运行全部测试。
