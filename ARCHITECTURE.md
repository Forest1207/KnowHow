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

**多源检索（`/api/research/*`）**：问题与概念块 → 检索计划 → PubMed / Europe PMC / Crossref 固定 HTTP 地址 → DOI/PMID 规范化去重 → 临时会话（`research_sessions` 表，不限会话数量，单个 1 MiB，7 天过期）→ 用户逐篇确认 Article/Review 后入库。单个来源失败单独报告。

**检索增强（`lib/research-search.mjs`，设计见 `docs/literature-search-design.md`）**：
- PubMed 用 ESearch + EFetch 取摘要；Crossref 过滤审稿意见、图表组件和基金记录。
- 配置 Worker 密钥 `OPENALEX_API_KEY` 后，各领域都会加检 OpenAlex（标题+摘要布尔检索，摘要由倒排索引还原）；未配置时跳过。
- 排序 = 0.6 概念覆盖（每个概念块计一次，核心概念权重 1.5）+ 0.25 各库名次 RRF + 0.1 被引次数（对数，1000 封顶）+ 0.05 有摘要。只表示检索相关性。
- 同时覆盖全部概念的结果少于 5 篇时，去掉最后一个概念自动放宽一次；生物医学/交叉领域从覆盖最好的至多 2 篇种子论文沿 Europe PMC 参考文献与被引扩展，最多补 10 篇。总预算 45 秒，超 15 秒跳过放宽、超 25 秒跳过扩展；每步记录在 `steps`。

**检索智能体（可选，`services/literature-agent/` + `lib/literature-agent.mjs`）**：配置 `LITERATURE_AGENT_URL` / `LITERATURE_AGENT_TOKEN` 后，对话检索在内置检索之后调用 Docker 服务：运行官方 PaperQA2 `run_agent` / `ToolSelector` 循环。联网检索、全文读取和引用遍历通过环境工具适配；RCS、回答与结束均由官方工具执行。全文片段为 `fulltext_passages`，摘要保持 `abstract`。精确标识符目标优先装载并默认在目标内取证，摘要成功补取全文时原子重建索引。最终 QA 接收原文、RCS 摘要和明确来源类型。原生答案引用先绑定真实片段与论文，再映射当前候选编号并随会话重新校验；`citationMentions` 按每次正文引用保留 `contextIds`，前端打开对应原文，旧会话不推断逐句对应。固定公开路线的下载失败状态保留为有界诊断。有效原生答案直接展示，失败时明确标注并保留已读证据。每请求独立内存与临时目录，不保存答案索引或模型配置。Worker 先保存账号绑定的 HMAC 任务键，向同一侧车异步提交一次并用短连接轮询；同键幂等，断连恢复只读已有结果，不重复模型调用。单实例重启/终态过期时标记结果未确认，不自动重提。

**研究任务编排（`services/literature-agent/app/research_graph.py`）**：默认 `langgraph` 引擎直接使用官方 StateGraph 与 Stanford Biomni ToolRetriever（固定提交原样保留并附 Apache-2.0 许可）。工具选择和任务规划共用一次模型请求，目标必须来自用户原问题；官方 PaperQA2 执行研究，依据原始证据检查缺口，预算允许时至多补查一次。两轮共用单请求的 Docs、身份与引用注册表，不重置总预算，不把不确定模型请求自动重发。未引入自由代码执行、外部 MCP、托管 LangSmith、持久检查点或新数据库。运行中任务轮询返回安全的阶段/数量事件；刷新恢复仍仅查询单实例已有任务，重启不具备续跑能力。`paperqa2` 单次原生引擎和旧 `pasa` 兼容路径保留。

**连续研究对话（`lib/research-dialogue.mjs`）**：
- `POST /api/research/chat` 按 `auto/chat/search/answer` 路由；普通聊天不强制检索，当前文献追问沿用已取回结果，新检索才生成策略、检索并综合回答。普通对话一般一次模型请求；新检索由首次模型工具调用进入原生 PaperQA2 多步循环，完成后直接使用原生答案，未完成时可用已有证据补充回答并标明状态。显式继续检索会再次进入检索，不把同会话限为一次。
- `research_sessions` 中 `kind: conversation` 的记录保存独立对话、版本、最近文献会话 ID 和附件摘录。与检索均不限制会话数量，单个 1 MiB、7 天期限；单段最多 40 轮。模型上下文为最近 12 轮且最多 24,000 字符，超出时开启新对话；书目检索接口排除对话记录。
- 每次请求携带用户确认、服务/地址/模型快照、requestId 和对话 revision。原子 payload CAS 只串行处理同一段对话，requestId 防止重复计费调用。研究对话不设置调用频率或账号级并发限制；不同对话可以并行。Worker 首轮选择工具；原生 PaperQA2 根据证据多次搜索、取证、回答并报告实际调用数。有效原生答案不再另做 Worker 综合；明确失败时才使用已有证据回退。结果不确定时先恢复同一对话；超过 5 分钟的中断可通过显式恢复接口标记为未确认，不调用模型。
- Worker 追问读取服务端当前检索候选，默认前 12 篇或用户关注的最多 8 篇；摘要最多 4,000 字符。原生搜索/取证的工作集合在单请求内独立维护，原生答案所引用的候选优先保留并回传原文。文中 `[n]` 绑定该次真实候选 ID，越界引用和不匹配实际摘要的引文拒绝作为有效回答展示。普通聊天不会伪造文献列表。
- 文献回答明确区分摘要、仅元数据和用户附件摘录。存在 PDF/DOI 链接不代表已读取全文；没有摘要不能推断结论。来源部分失败、截断、覆盖不足显示在回答旁。当前不提供完整系统综述、全文检索或证据质量自动评级。
- `GET /api/research/conversations` 与 `GET /api/research/conversations/:id` 恢复用户自己的会话；`POST /api/research/conversations/:id/recover` 结束已超时的未确认请求。浏览器只存当前对话 ID，正文在服务端按账号隔离。

**订阅式 Crossref 检索（`/api/search`、`/api/discovery/*`）**：
- `crossref.mjs`：固定时间窗口 + cursor 分页，每次点击最多 3 页 × 100 条。每页结果和检查点在同一次 CAS 写入中提交；只有窗口完成才推进水位，下一次与上次重叠 2 天。
- `crossref-gate.mjs`：D1 上的 Crossref 全局闸门，所有 isolate 共享，最多 1 个在途请求、间隔 ≥ 1 秒，遵守 Retry-After。Europe PMC / PubMed / arXiv 使用 `identifier_gate` 按来源隔离，并与同来源标识符查询共享排队和退避；不同来源不互相阻塞。
- 候选区：最多 500 条 / 2 MiB，满额时中止当前页并报错。
- `POST /api/discovery/import`、`/dismiss`：1–100 个候选 ID；已有 DOI 或规范化标题跳过；服务器从已存候选生成条目。
- `POST /api/discovery/enrich`：每次 1–5 篇，按 DOI 查 Europe PMC / PubMed，只补空缺摘要并记录 `abstractSource`。
- `POST /api/discovery/confirm-type`：记录用户的 Article/Review 确认；`article_review` 策略下未确认的候选不能入库。

## AI 服务

- 配置存 `ai_providers` 表，API Key 用 `PKM_PROVIDER_ENCRYPTION_KEY` 做 AES-256-GCM 加密，响应里只返回 `hasKey`。
- 用户明确确认的连接检查、单篇解析或研究对话发送才调用模型。端点必须是 HTTPS 公网域名；调用前检查 DNS，每次 45 秒超时。单篇解析同一服务 15 秒节流；研究对话不设频率限制，保留同对话在途锁、requestId 防重复及账号数据隔离，研究检索按原生 PaperQA2 工具轨迹执行，并展示用量。失败不自动重试，未确认结果保留费用提示。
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

## 持久研究对话（待真实 AI 验收后启用）

研究对话的新存储、独立任务 worker、SSE 与引用定位见 [实现与发布说明](docs/research-dialogue-streaming.md)。对话迁移到持久表；上述旧 `kind: conversation` 的 7 天/40 轮说明仅适用于迁移前版本，检索缓存仍有 TTL。
