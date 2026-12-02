# Excalidraw 研究白板

知识画布入口使用 Excalidraw 0.18.1（MIT）。React 仅作为浏览器岛加载，不改变现有原生 JS 资料库与研究工作流。`scripts/build-whiteboard.mjs` 打包独立 ESM、CSS、字体及许可证，`sync-ui.mjs` 生成带哈希的生产资源。为兼容严格 CSP，构建对锁定版本的字体加载做两处明确适配：仅使用本地字体，SVG 嵌入所用 WOFF2 字体区段，跳过需要 eval 的可选字形子集压缩；不修改绘图逻辑。升级 Excalidraw 必须复核该适配。旧几何工具保留用于旧格式校验和迁移，页面不再启动旧绘图引擎。

## 使用

- 思维图 → 新建白板，或“预览并迁移旧画布”。迁移必须确认；完整原工作空间先备份到 R2，原研究记录保留；已迁移作用域禁止旧画布编辑。迁移推进工作空间版本，阻止迁移前的过期保存。备份可由所有者下载。
- Excalidraw 原生选择、框选、形状、箭头、自由绘制、文字、图片、分组、图层、框架、缩放和平移，以及撤销/重做。
- “关联研究记录”先预览并确认标题/摘要副本，再加入白板。原文献、完整笔记、项目记录可在侧栏阅读并打开原编辑器。原内容变化后可核对并创建新的摘要副本，不静默刷新共享内容。
- 在画布选择同一研究问题的一条证据与一条结论，点击“确认研究支持／反对关系”，进入原研究表单核对立场、引用来源并保存。画布中的普通箭头不会自动成为研究论证。
- `.excalidraw`、PNG、SVG 导出；JSON Canvas 导入及显式有损导出。导出剥离私有绑定标识，不授予原记录访问权。图片资源通过已授权画布读取，不使用公共 R2 URL。
- 未确认保存会保留账号+白板隔离的 IndexedDB 草稿；网络恢复使用原请求编号重试。确认丢失时服务端回执去重；撤销权限后保留本地导出能力。

## 协作与边界

登录、有效成员、Origin 和 X-PKM-User 校验在主应用；所有者通过现有账号邮箱授予查看或编辑权限。发布共享前必须核对当前完整画布版本和其中全部图片/文字/摘要。没有匿名链接。已有共享成员只能看到白板副本，无法取得私人来源 ID、完整原笔记、附件 PDF、AI 对话或迁移备份。

主应用签发 60 秒 HMAC 连接票据（含画布、成员、用途和权限版本），通过 WebSocket subprotocol 传递，不放入 URL。独立 Cloudflare Worker 使用 Durable Object 串行化单画布写入，D1 保存规范场景与幂等回执，R2 保存图片。确认回包发生在 D1 事务完成后；连接恢复从 D1 读取，不依赖内存中尚未落盘的场景。DO 休眠/重启后同样可从 D1 恢复；游标和在线成员不持久化。

合并遵循 Excalidraw 的 version/versionNonce 规则，删除采用 tombstone；并发编辑同一个元素时按该规则选取一个版本，并非逐字符协同文本编辑。背景色使用基于场景版本的乐观并发。权限在每条消息及每个场景广播前核对，成员变更通知立即核对在线连接；通知失败时心跳/10 秒检查仍会关闭已撤销连接。共享数据保存经 DO 处理，服务配置缺失时共享白板禁止降级为独立 HTTP 写入。

当前容量限制：每白板 10,000 元素且场景 JSON 最大 1.8 MB（先达到者生效），单图片 20 MB、图片总量 100 MB、最多 20 个在线连接。大白板应拆分。未实现跨白板全文搜索、历史版本浏览或附件垃圾回收；回执和迁移备份保留，不自动清理。迁移中断时不可见的暂存绑定/备份可能残留，可在确认无对应白板后由维护者清理。

## 部署顺序

本次运行环境未登录 Cloudflare，以下生产部署尚未执行。不能将本地通过的协作测试视为线上部署完成。

1. 备份生产 D1/R2；向主应用使用的同一个 D1 执行 `drizzle/0008_whiteboards.sql`（或通过已有 Drizzle 迁移流程）。必须先迁移数据库再更新应用。
2. 在 `collab/wrangler.jsonc` 将占位 `database_id` 替换为实际共享 D1 ID；核对数据库名称。`ALLOWED_ORIGINS` 填主应用的精确 HTTPS origin，多域名以逗号分隔。不得使用 `*`。
3. 使用 Cloudflare 登录或部署令牌，在协作 Worker 和主应用都配置同一个随机、至少 32 字节的 `COLLAB_SIGNING_KEY`。密钥只放 Worker secret，不提交到仓库、不放前端环境变量。协作侧使用 `wrangler secret put COLLAB_SIGNING_KEY --config collab/wrangler.jsonc`。
4. `npm run build:collab` 检查构建，然后 `wrangler deploy --config collab/wrangler.jsonc` 部署 DO Worker（包含 v1 SQLite DO 迁移）。不需要独立 R2 绑定；图片由主应用鉴权存取。
5. 主应用配置 `COLLAB_SERVICE_URL=https://<协作-worker域名>`。主应用 CSP 会只额外允许这个服务对应的 WSS origin。重新构建并发布主应用和 `public/whiteboard` 全部资源。
6. 用三个受邀测试账号验收所有者、编辑者和只读成员；测试修改实时广播、刷新恢复、撤销连接、越权原记录读取被拒绝、图片与导出、停服草稿恢复。

不配置协作服务时可用私人白板，界面明确显示未部署，禁止分享。回退应用前先停止协作写入并备份数据；不要回滚/删除白板表或让旧页面编辑已迁移作用域。原工作空间快照可下载人工核对，不自动覆盖新研究记录。

## 验证

- `npm run test:whiteboard`：真实 Miniflare D1/R2/SQLite Durable Object/WebSocket，迁移备份、来源隔离、重复请求、并发写入、权限撤销、重连、2,000 元素/20 连接。
- `npm run test:whiteboard:browser`：先启动本地应用并运行 `node scripts/seed-local.mjs`，使用已安装的 Playwright 和 Chromium 验证实际绘制、撤销/重做、断网草稿、刷新恢复、PNG/SVG/JSON 导出和确认研究摘要。
- `npm run test:whiteboard:collaboration`：三个独立 Chromium 页面，双编辑者并发、只读场景导出、重连和通过真实成员接口撤销连接。
- `npm run typecheck`、`npm run build`、`npm run build:collab`。

浏览器测试只访问 `127.0.0.1:5173`，创建带“浏览器白板测试”前缀的独立白板。`tests/whiteboard/fixture-worker.mjs` 的测试身份头仅用于测试环境，不被生产打包入口导入。
