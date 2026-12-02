# Sites 数据库 + 独立协作服务

生产部署使用 `collab/server.mjs`（Bun WebSocket 服务），可由 Railway Function 运行。原 `collab/worker.mjs` 仍是自管 Cloudflare 同账户 D1 的可选部署，不用于 Sites 托管数据库。

浏览器 → 协作服务 → Sites `/api/internal/collaboration/:board/:action` → 原 D1。图片继续经过原 Sites 鉴权接口访问 R2；协作服务不连接 D1/R2，也不接触完整笔记、文献附件、AI 对话或私人来源定位信息。

## 权限和一致性

- 浏览器仍通过主应用登录、获得短期连接票据。WebSocket 入口验证精确 Origin、票据用途、画布和权限版本。
- 内部接口使用独立的 `COLLAB_BRIDGE_KEY`，验证短期 HMAC、画布路径、操作用途和完整请求体摘要。浏览器票据不能用作内部接口凭据。接口只允许 `health/access/scene/update`，没有任意 SQL、原记录或附件读取操作。
- 每次读写都由 Sites 重新核对有效成员及画布角色。写入使用原 D1 CAS 与幂等回执；只有 D1 确认后才返回 ACK。确认丢失可使用原 requestId 重试；变更内容后重用 requestId 会被拒绝。
- 外部服务仅持有在线连接与短暂同步状态。服务重启后从 Sites 恢复场景。每 3 秒检查权限和新版本，也可发现部署重叠期间其他实例提交的更新。共享权限变化通过主应用即时通知现有连接；瞬时通知失败由周期检查补偿。游标最多复用 2 秒内的权限检查。
- 存储故障不会返回虚假保存成功；关闭连接或报告错误，由现有浏览器 IndexedDB 草稿机制保存未确认操作。
- 默认每画布最多 20 个连接，服务总计 200 个连接，单消息 2 MiB，每画布待处理操作最多 32 个。生产建议单副本；D1 仍是唯一持久化事实来源。

## 配置

Sites：

| 变量 | 类型 | 内容 |
|---|---|---|
| `COLLAB_SERVICE_URL` | 普通环境变量 | Railway 协作服务 HTTPS origin |
| `COLLAB_SIGNING_KEY` | Secret | 浏览器/主应用至协作服务的票据密钥 |
| `COLLAB_BRIDGE_KEY` | Secret | 协作服务至 Sites 的独立密钥 |

协作服务：`SITES_ORIGIN`、`ALLOWED_ORIGINS`（精确站点 origin）、`PORT`，以及与 Sites 对应的上述两个密钥。两个密钥应分别随机生成，至少 32 字节；不可写入源码或前端。

`npm run build:collaboration` 生成 `.tmp/collaboration/function.mjs`，可作为 Railway Function 完整代码部署；无外部运行时依赖。`/healthz` 检查进程配置，`/readyz` 实际执行签名 Sites 读库健康检查。两个接口都不返回数据库内容或密钥。

发布顺序：测试并构建代码 → 部署并配置独立服务 → 将其 URL 和密钥配置到 Sites → 发布对应 Sites 版本。首次启用时外部服务的 `/readyz` 在 Sites 新版本上线前会返回不可用，这是预期状态。保留 Sites 现有数据库绑定和站点访问策略。

## 验证记录

本次执行在隔离的 Miniflare D1/R2 与真实 Bun WebSocket 进程之间完成签名 HTTP 链路测试，测试脚本留在工作空间验证目录，不重新加入已被移除的发布测试文件。覆盖签名篡改、错误密钥/用途、过期票据、三角色并发、幂等、服务重启、原记录隔离、权限降级与撤销、错误 Origin、存储故障和 2,000 元素/20 连接。

上线后应检查 `/readyz` 返回 `ready: true, protocol: 2, storage: sites-rpc`；再以真实成员账号打开共享画布验收。不要为了探测健康而创建生产用户或向现有研究画布写测试数据。
