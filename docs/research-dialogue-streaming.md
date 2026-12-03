# 持久研究对话与生成任务

本次实现保留原生 JavaScript 界面、Sites D1/R2 和现有模型配置。界面使用全站字体与布局；模型和回答方式折叠到输入区菜单。没有复制 Chatbox、LibreChat 或 PaperQA 的源码。

## 已实现

- 会话和消息分表长期保存，手动删除；读取时迁移仍有效的旧临时会话。已过期旧会话不恢复。
- 编辑问题和重新生成创建原会话中的分支；切换分支恢复该分支的文献会话与附件上下文。
- 全部会话按标题/问答内容搜索，项目筛选、分页、重命名、当前分支 Markdown/完整消息树 JSON 导出。
- 生成请求先持久入队，返回任务 ID；同一请求 ID 绑定相同提交内容。同会话仅一个活动任务。
- SSE 增量正文、停止、错误后的手动重试、按事件序号续接。切走页面不取消后台任务。
- 部分回答单独标记，终态答案继续经过现有引用校验。隐藏思考、工具参数与引用映射不会作为回答正文显示。
- PDF/文本附件私有保存，PDF 引用保留实际提取的页码和摘录。点击引用打开对应页并匹配原文高亮；不存在的摘录不高亮。
- 项目证据保存引用快照与附件定位；删除会话保留已存证附件。未提交附件 24 小时后由 worker 清理；R2 删除失败保留 D1 重试记录。

## 服务结构

`research-worker/server.mjs` 是独立的 Bun 服务，默认最多同时维持四个生成任务。它通过签名接口领取任务、续租并维持 Sites 执行连接。模型密钥仅由 Sites 现有加密配置读取，worker 不持有用户模型密钥。此版本的模型调用/结果校验仍运行在 Sites。

任务租期 45 秒，每 10 秒续租。领取后未派发的任务可以重新领取；派发后连接状态不明的任务标记中断，保留部分回答，由用户手动重试。停止优先于尚未提交的完成事件。worker 重启不会自动重复模型调用。

浏览器事件连接每 24 秒重新建立，最近 200 个事件可重放，更早游标回退到当前正文快照。消息上下文仍只取最近 12 轮、最多 24,000 字符；会话当前分支保留原有 1 MiB 容量限制，移除原来的 40 轮硬限制。

## 迁移、配置与发布

1. 应用 `drizzle/0009_research_dialogue.sql`（已登记 migration journal）。迁移为新增表，不删除原资料库或检索缓存。
2. Sites 配置 `RESEARCH_BRIDGE_KEY`，与专用 Railway 服务相同，随机值至少 32 字符；不要提交到仓库。
3. 专用服务配置 `SITES_ORIGIN` 为主站 URL、`RESEARCH_BRIDGE_KEY`，平台提供 `PORT`。不要改用现有协作或文献服务。
4. 可从仓库根目录用 `research-worker/Dockerfile` 构建；或 `npm run build:research-worker` 生成 `.tmp/research-worker/function.mjs`，部署为 Bun Function。检查 `/readyz` 的签名桥接与数据库就绪状态。
5. Sites 的 `RESEARCH_JOBS_ENABLED` 默认关闭。开启后 `/api/state` 公告能力，新 UI 使用 jobs；旧浏览器 `/chat` 返回刷新提示，避免将异步回执误认为已完成回答。
6. 回滚时关闭该开关，新页面回到原同步入口；已开始的任务和持久会话仍可读取。旧同步入口不得与同一会话的活动 job 同时运行。

生产启用前仍需用站点登录会话验收真实模型：首段延迟、真实流协议、停止、断网/切换页面续接、worker 重启、项目绑定、实际 PDF 引用与保存证据。当前未创建或部署生产研究 worker，也未修改线上开关。

## 验证记录

- `npm run test:research`：SQLite 数据层、真实本地 D1 HTTP、SSE、provider 模拟流、worker 并发测试。模型响应是明确的测试夹具，不计为真实 AI 验收。
- `npm run test:research-ui`：需先启动 `npm run dev` 并运行 `node scripts/seed-local.mjs`。Playwright 使用本地测试身份和 API 夹具验证增量显示、切页续接不重复提交、停止、搜索输入焦点和移动布局。
- `npm run typecheck`、`npm run check:client`、`npm run build`、`npm run build:research-worker`。

站点验收阻塞：Cloud 浏览器工具在初始化时返回 `the gaas-browser node_repl sandbox cannot be disabled`，无法使用已登录会话。未绕过站点鉴权，未将本地夹具结果标为生产成功。
