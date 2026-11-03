# 知域模块边界与按影响验证

## 状态与范围

这是仓库内的设计及实施约束，不代表所有模块已经拆出。基线为 v22 / `a4bf11519cd640660a9e70717f7796906d87a248`。AI 模型策略改进暂停；后续用户明确要求的提示模板查看/编辑作为独立切片推进。不引入代理框架、微服务、消息总线或新的状态管理依赖。

当前优先切片是**检索发现 → 待审核候选 → 用户明确选择入库**。这是有意改变产品行为的切片；后续代码搬移才要求行为不变。不得把这两类工作混为一次“大重构”。线上历史数据清理独立审批、执行和验收，不能通过重构或迁移顺手删除。

## 1. 已存在的真实边界

| 模块 / 真实文件 | 拥有的状态与职责 | 现有公开接口 / 调用者 | 依赖限制 |
| --- | --- | --- | --- |
| HTTP 装配：`app/api/[...path]/route.ts`, `lib/api.ts` | 路由顺序、鉴权入口、请求体限制、错误响应；目前也包含工作区存取及各业务编排 | `handle(Request)`；GET/PUT/POST 均指向它 | 只有装配层读 Cloudflare `env`；业务函数接受显式依赖是后续目标 |
| 身份：`lib/auth.ts`, `auth-config.ts` | 身份映射、成员资格、邀请、登录关联、Origin 校验 | `authRoutes`, `identity`, `resolveMember`, `strictOrigin` | 不依赖资料库 UI；所有资料业务必须使用服务端确认的 owner |
| 工作区模型：`lib/pkm.mjs` | schema v2 校验、规范化、DOI 去重、来源元数据更新 | `emptyState`, `validate`, `doi`, `mergeCrossref` | 已依赖 `ai-result.mjs` 维护旧解析证据；本轮保留，不为“纯净分层”改写它 |
| 检索引擎：`lib/crossref.mjs` | 固定时间窗口、分页游标、重试和检查点校验；不自行保存资料库 | `runCrossrefSearch`, `validateCrossrefCheckpoint`, `crossrefRequestURL`；`onPage` 交给调用方落盘 | 显式 `fetchImpl`、`now`；不接触 DOM、身份或 R2 |
| Crossref 访问协调：`lib/crossref-gate.mjs` | D1 上共享的访问节流状态 | `sharedCrossrefFetch(db, url, options, fetchImpl)` | 不决定是否将结果入库；不承载用户资料 |
| 附件：`lib/api.ts` 附件路由，`ui/attachment-preview.mjs` | 服务端 D1 附件记录及 R2 对象；客户端仅拥有预览生命周期 | 上传/下载 HTTP；`openPreview`, `closePreview`, `inspect`, `readLimited` | 对象按 owner 隔离；上传 CAS 失败须清理刚写入对象/记录；预览过期/取消不能显示迟到内容 |
| AI：`lib/providers.mjs`, `ai-attachments.mjs`, `ai-result.mjs`, `attachment-inspect.mjs` | 配置与加密凭证、受限调用、证据准备、结果/历史/失效规则 | 现有导出及 `/api/providers*`, `/api/ai*` | 保留确认、端点检查、费用提示；本轮不新增调用或改变提示词 |
| 主界面：`ui/app.js` | 全局 `state/revision/busy`；视图、筛选、选中项、编辑器；另有会话、服务商、邀请、登录关联局部状态 | 当前是同一 classic script 内部函数，无模块导出 | 目前存在闭包/全局耦合；不能只把函数复制到独立文件就视为解耦 |
| 外观/登录界面：`ui/appearance.js`, `ui/login.js` | 外观设置与侧栏；独立登录表单状态 | 各自初始化和 DOM 事件 | 不因检索候选功能重写 |
| 发布装配：`scripts/sync-ui.mjs`, `vite.config.ts` | 从 `ui/` 生成 `lib/ui.ts`, `lib/login-ui.ts`、public 资源与 app 内容哈希 | 构建时调用 sync；HTML 指向 hashed app | `public/*`, `lib/ui.ts` 是生成结果，不是独立业务源码 |

### 特别注意当前装配

- `ui/app.js` 在基线约 67.5 KB，虽然只有 278 行，但很多行包含完整函数；`lib/api.ts` 约 13.1 KB / 84 行。按行数判断复杂度会失真
- `sync-ui.mjs` 复制 classic script，不打包前端模块。直接加入静态 `import` 会改变加载协议；新增浏览器文件还必须进入复制/哈希/缓存一致性验证
- API 单测中有删除 import 再注入符号的旧夹具；UI 单测中有 `vm` 运行源码并读内部变量的夹具。移动代码会影响这些夹具，即使产品行为未变
- `test-auth.mjs` 已提供将真实入口打包到本地 Miniflare 的组装测试方式；优先复用该方式验证真实依赖连接，不用源码字符串匹配代替功能断言

## 2. 第一切片：发现与入库分离

以下约束已用于 v23 首个模块切片；实际文件、接口和验证边界见第 5 节。

### 三个不同责任

1. **发现**：订阅参数输入 Crossref 引擎；分页结果进入候选集合。保存分页和检查点必须使用同一个工作区 CAS，成功页在后续失败时仍保留
2. **待审核候选**：保存服务端获取的来源元数据、来源订阅、获取时间及可稳定引用的 ID。与 `items` 分开。候选不是正式资料，不出现在资料库、图谱、AI 处理入口或正式条目数量中
3. **入库**：只接受明确选择的候选 ID；从服务端已有候选读取元数据。不得信任客户端传入任意论文对象、owner 或伪造来源；只有该入口可从候选创建正式资料；本切片对已存在的 DOI/规范化标题跳过，不刷新其元数据

### 状态所有权与契约

- 浏览器持有临时勾选项；刷新/重开后不应自动发起入库
- 候选、检索检查点及运行记录由服务器控制。普通 `PUT /api/state` 不得伪造、清空或覆盖它们
- 入库应携带预期工作区 revision；拒绝过期版本和不存在/越权的候选 ID。一次入库中的资料变更和候选处理结果须原子提交
- DOI 重复不得制造新条目。已有条目的人工笔记、标签、关联、附件必须保留；如果允许显式刷新已有元数据，要给出区别于“新增”的计数，沿用现有覆盖/AI 失效规则
- 未勾选候选不进入资料库。检索本身不得修改已有资料的元数据、解析结果或历史版本
- 候选需有大小限制及确定的满额策略；达到限制要明确报错或暂停，不能静默丢弃仍声称成功。历史 schema v2 缺少候选字段时视为空集合
- 清理历史已入库论文是另一条操作链；候选清空不能作为删除正式资料的替代接口

### 允许的依赖方向

`HTTP 装配 → 检索/入库用例 → 候选模型、工作区 CAS、pkm DOI/校验契约`

`检索用例 → crossref 引擎 → 注入的 sharedCrossrefFetch`

`UI 检索页 → HTTP 客户端 → API`，UI 不直接 import 服务端 DB/AI/鉴权模块。

候选模块不 import `api.ts`，不读取全局 env，不调用模型，不渲染 DOM。不要引入反向回调，让核心模块依赖整个 app 对象。

## 3. 后续行为不变的拆分顺序（尚未实施）

每次独立提交、独立验证。先保留旧接口，迁移调用者后再删除兼容代码。

| 顺序 | 建议新文件 | 从哪里搬出 | 最小公开契约与状态所有权 |
| --- | --- | --- | --- |
| 1 | `lib/workspace-store.mjs` | `api.ts` 的 `read` / `write` | `createWorkspaceStore(db)` 返回 `read(owner)` / `write(owner,state,expectedRevision)`；返回 `{state,revision}`。只管 JSON 持久化和 CAS，不擅自合并冲突、不重试覆盖 |
| 2 | `lib/search-service.mjs` | `/api/search` 的编排 | 显式传入 owner、store、fetcher、clock；拥有本次分页计数和提交次序。HTTP 解析、鉴权、错误外壳仍留在 API |
| 3 | `lib/state-service.mjs` | `PUT /api/state` 的服务器字段保护 | 接受 current、candidate、expectedRevision，复用 validate 与证据保护；保护规则有单独测试 |
| 4 | `ui/search-view.js` 或 `.mjs` | `subscriptions`, 编辑器、候选列表/选择行为 | 注入 `getSnapshot`, `api`, `commitSnapshot`, `notify`, `setBusy` 和必要 DOM helpers；自身只拥有选择状态，不能直接改全局 revision |
| 5 | `ui/workspace-client.js` 或 `.mjs` | `api`, `mutate`, `init` 中可分离部分 | 会话变化和读回验证有明确钩子；全局工作区快照只保留一个写入口。先移测试，再选适合当前构建的加载方式 |

上述是目标契约，不是现有导出。第一切片若无需搬出 CAS，先保留现有 read/write；不要为了目录整齐把所有路由一起迁移。UI 的 classic-script → ESM/打包迁移作为单独切片验证，避免与检索行为变更叠加。

## 4. 按影响测试，而不是每次全库重跑

选择规则：改动模块的直接测试 + 公共契约的直接调用者 + 一条真正装配链。是否需要扩大范围由共享依赖变化决定，不由文件是否“看起来无关”决定。AI 测试全部使用合成数据/模拟响应，不发付费请求。

| 改动范围 | 模块/契约测试 | 装配测试 | 可跳过（前提：依赖及公共行为未变） |
| --- | --- | --- | --- |
| 只有本设计文档 | `git diff --check`，核对实际符号/路径 | 不需要运行产品测试 | 所有运行时测试、构建、部署 |
| 候选与显式入库 | 新候选单测：重复 DOI、已存在条目、坏 ID、容量、保护人工字段；候选 API 测试 | `test-search-api.mjs`；`test-v2.mjs` 中 state/CAS/保护字段；UI 检索/选择测试；真实本地 D1 入口验证隔离和冲突 | 服务商 DNS/诊断/真实模型；外观和登录表单完整回归 |
| Crossref 分页/节流 | `test-crossref.mjs`, `test-crossref-gate.mjs` | `test-search-api.mjs` 与候选入库链 | 附件渲染、外观、服务商传输 |
| pkm 校验/mergeCrossref | `test-v2.mjs`, `test-metadata-ai.mjs`, `test-topic-links.mjs`；涉及 review 校验时加 `test-structured-review.mjs` | state 保存、候选入库及现有资料刷新 | 未改动的 DNS 网络诊断、登录 UI；不能跳过证据失效测试 |
| 工作区 store 或 API 公共入口 | 新 store/CAS 单测、`test-v2.mjs` | `test-auth.mjs`, `test-search-api.mjs`；附件回滚与 AI 保存冲突的模拟用例 | CSS/外观；公共入口变化不能把鉴权当“未改动组件”跳过 |
| 只改检索 UI | 候选渲染、勾选/取消/全不选、重复点击、失败保留选择、过期版本恢复；现有 `test-ui.mjs` | 页面加载→检索→选择→入库→读回；同步资源哈希检查 | 后端 DNS/AI 提示词测试；若共享会话/锁变更，需追加 linking/session/preview 用例 |
| 身份/会话/权限 | `test-auth.mjs`, `test-login-ui.mjs`, `test-linking-ui.mjs` | workspace、附件、候选、provider 的跨账号隔离 | 与身份不相交的纯分页和外观逻辑 |
| HTML、构建、依赖或静态资源加载协议 | `test-ui.mjs` 哈希/HTML 断言及受影响 UI tests；依赖变更加 `test-dependency-security.mjs` | `npx tsc --noEmit`、`npm run build`；实际加载资源路径/浏览器烟测 | 仅在能证明不相交时跳过单独业务全集；全局构建配置变更需要扩大装配覆盖 |

### 第一切片必须覆盖的集成断言

1. 检索三页后，候选/检查点增加，`items` 逐字段不变
2. 入库 2 个候选，只处理对应 2 个；重复者 skipped，新条目 added；未选部分保持候选；响应计数与读回一致
3. 重复 DOI、重复提交不产生重复论文；提交过期 revision 返回 409，不隐式重试
4. 用户 B 的候选不可被用户 A 入库；会话变化、跨站写入都被现有入口拒绝
5. 分页过程中发生 CAS 冲突，已保存页仍可读，后续游标不能覆盖新状态
6. 普通备份导入/PUT 不能伪造候选、检查点、运行记录或附件/AI 证据
7. UI 未选择时无法提交，取消不写入；失败能恢复操作；连续点击最多触发一个在途提交
8. 旧备份、空资料库、候选已入库/不再存在时有稳定结果；服务端与 UI 使用相同返回字段

现有 DOM-contract tests 不等于浏览器视觉验收，模拟身份不等于线上登录验收。最终报告分别写清“模块通过 / 装配通过 / 浏览器已验证或未验证 / 未部署”，不要把局部通过写成全栈验证通过。

### 已实现的测试选择器

- `scripts/test-impact-map.mjs` 是人工维护的影响映射；`scripts/test-affected.mjs` 负责检测变更、解释选测原因并执行测试
- `npm run test:affected -- --dry-run --json`：仅预览选测计划。省略 dry-run 才实际执行；单独 `--json` 不表示只预览
- 默认比较 HEAD 与当前工作区，包含暂存、未暂存及未忽略的未追踪文件；`--baseSHA REF` 从 merge-base 比较并包含本地改动
- `--files PATH ...` 显式指定范围，替代自动检测，不可与 baseSHA 混用；只能用于已确认的修改范围，不能靠漏报文件缩小测试
- `npm run test:affected:check` 测试选择器自身；`npm run test:full` 运行当前全部 `test-*.mjs`
- 纯 Markdown 变更不选运行时测试；`git diff --check` 另行执行。未知路径、共享入口、身份/存储/schema/依赖变化保守选择完整 suite；映射缺少测试也回退完整 suite
- 当前映射比上方目标矩阵更保守：例如 `api.ts`、`pkm.mjs`、`crossref-gate.mjs` 仍触发全量。只有继续拆出稳定契约并验证依赖后才收窄，不能把该矩阵理解为已经自动精准追踪全部依赖
- runner **只执行测试文件**，不会自动运行类型检查、构建、浏览器检查或部署。受影响的装配验收仍需另行运行 `npx tsc --noEmit`、`npm run build` 及相关浏览器烟测

## 5. 本轮落地记录

- 本文完成 v22 代码检查；未因本文修改运行时代码或数据
### v23 已实现并部署的首个模块切片

| 文件 | 真实导出 | 状态/约束 |
| --- | --- | --- |
| `lib/discovery.mjs` | `CANDIDATE_LIMIT`, `CANDIDATE_BYTE_LIMIT`, `queryTerms`, `candidateKey`, `discoveryState`, `stageCandidates` | `state.discovery.candidates`，最多 500 条 / 2 MiB，且受工作区总量及检查点预留约束；逐条记录来源、订阅、query、词项命中及 screening 理由；查询词命中只展示字面证据，不声称语义相关性已验证；满额中止当前页 |
| `lib/library-admission.mjs` | `admitCandidates`, `dismissCandidates` | 接受 1–100 个不重复候选 ID；已有 DOI/规范化标题跳过；入库/跳过后的所选候选移出队列；人工字段及已有资料不变 |
| `lib/library-cleanup.mjs` | `cleanupPreview`, `cleanupImported` | 仅按 provenance.source 为 Crossref 界定范围；带附件条目报告 blocked；确认、revision、完整预览 ID 集合必须一致；与候选队列独立，不删除 R2 附件 |

已实现的 HTTP 契约：

- `GET /api/discovery` → `{revision,candidates}`
- `POST /api/discovery/import`，body `{revision,candidateIds}` → `{state,revision,result:{added,skipped}}`
- `POST /api/discovery/dismiss`，body `{revision,candidateIds}` → `{state,revision,result:{dismissed}}`
- `GET /api/library/cleanup` → `{revision,itemIds,count,items:[{id,title,doi}],blocked:[{id,title,attachmentCount}]}`
- `POST /api/library/cleanup`，body `{revision,itemIds,confirmed:true}` → 清理结果；必须在服务端重新计算范围

### 验证与发布记录（2026-10-15）

- v23 已部署，源提交 `79573fb`，部署标识 `appgdep_6ad0db32b2b081918afa5931fac29d12`（发布结果由主任务确认）
- 主任务报告本轮 267 项测试通过；检索/入库链有本地模拟外部响应及真实本地 D1 的集成覆盖。新界面包含 `test-discovery-ui.mjs`，纯模块测试为 `test-discovery.mjs`
- 线上候选界面已只读检查；部署后没有重新执行真实网络检索或实际候选入库，不能声称这两条线上写入链已实测
- 获得明确批准后的历史清理由主任务执行并核实：删除 191 条 Crossref 来源条目，保留 1 条手工录入且带 PDF 的条目。这是单独授权操作，不是自动迁移行为
- 本轮不产生模型付费调用。仍未完成整个 `lib/api.ts` / `ui/app.js` 的拆分；第 3 节其余模块仍为后续建议

### 下一独立切片：可查看/编辑提示模板（本地验收完成，待发布）

- 工作副本新增 `lib/ai-template.mjs`，集中默认模板、模板校验、描述/哈希与最终文本组装；配套 `test-ai-template.mjs`
- 已实现接口为 `GET/PUT /api/ai/template`，使用当前已鉴权用户所属工作区及 revision CAS；这里的 owner 指存储隔离身份，不表示仅邀请系统中的 owner 角色可编辑
- 模板文本按普通文本处理；查看、保存不调用模型。服务地址、密钥、模型选择、发送协议和平台固定规则不交给模板控制；最终资料仍由服务端追加
- 解析准备响应提供 `promptPreview` 和 `templateHash`；最终提交校验 `expectedTemplateHash`，模板变化后必须重新确认。模板不会触发链接抓取
- `test-impact-map.mjs` 已加入模板模块及解析消费者的测试映射；主任务报告此切片 278 项测试和构建通过。此处仍不表示已发布或已进行真实模型调用

### 可编辑实际请求模板
- `lib/ai-request-template.mjs` 负责受限 cURL 解析、参数验证、SHA-256 设置指纹及实际请求体编译；不执行 shell 或 JavaScript
- `/api/ai/request-template` 使用工作区 CAS 保存，通用资料导入不能覆盖。准备与发送共用编译器，确认绑定模板指纹、资料指纹与服务配置
- 服务地址可用 `{{endpoint}}` 或与当前配置严格相等的完整端点；认证只能使用 `{{api_key}}` 占位符。地址变更须通过已有服务配置流程
- `{{model}}`、`{{system}}`、`{{content}}` 和 `{{thinking}}` 是类型化变量；资料及附件只注入一次。默认 thinking 为 DeepSeek disabled，其他服务省略；用户显式配置按原值发送
- `test-ai-request-template.mjs` 覆盖可见预览/实际发送一致性、编辑生效、默认保存等价性、端点锁定、参数拒绝、CAS/隔离/导入防伪。响应支持 16000 token 上限、64000 字符原文和 512000 字节网络响应

### 2026-10-16：期刊范围与索引证据切片（发布状态由主任务另行确认）

此切片的真实范围是 **Crossref 发现候选 + Europe PMC / PubMed 按 DOI 补充索引证据**。后两者没有独立发现新论文，不能称为完整多源检索、穷尽每日发表量或后台实时监测；仍无后台调度器。所有查询先进入候选区，继续保留 500 条 / 2 MiB 上限、页面级 CAS 和手动选择入库。

- 订阅新增可选 `journalIssn`、`untilDate`、`typePolicy: 'article_review'`；关键词只有在提供有效期刊 ISSN 时才能为空。ISSN 规范化并验证校验位；截止日期含当天，检索时不得超过今天或早于起始日期
- `crossrefRetrievalKey` 将关键词、起始日、ISSN、截止日、类型策略纳入进度身份。旧订阅无新字段时仍使用原身份，能够继续旧游标；参数改变即清除原范围的游标及成功证据。`lastAttempt` 保留，不能借编辑绕过冷却
- 候选保留 `journal`、`issns` 和类型策略快照；日期缺失精度不补造。无关键词的期刊查询不报告“未命中检索词”；缺失或不匹配的期刊 ISSN、日期越界均显示待核实理由
- `lib/literature-evidence.mjs` 拥有索引响应解析、精确 DOI 匹配、分类证据、摘要来源和人工类型确认。Europe PMC 的 MED 记录与 PubMed 属于同一证据族，不当作两份独立证据。普通 Journal Article 标签不等于出版商的 Article 栏目；标题含 letter/comment 不作为排除依据
- 索引证据使用 `candidate.evidence`；只补充原本空缺的摘要，并以 `abstractSource` 留下来源。检查失败/无收录/冲突明确保留状态，不制造全文或类型保证
- 新界面默认 `article_review`。该策略下，每个候选均须用户显式确认 `typeConfirmation={type:'article'|'review',source:'user',confirmedAt}` 后才能入库；即便索引支持 Review 或研究类型，也不能绕过确认。旧订阅/候选无策略字段时维持原有广义导入行为
- 入库前对整个选集做确认预检，失败不得部分修改；期刊、索引证据、摘要来源及人工确认都保存在正式条目的 provenance 中。普通工作区 PUT 不能伪造这些服务端候选证据
- 新网络代码只访问固定公开索引端点，不接受任意远程 URL；与 Crossref 共享 D1 全局一秒一请求协调及 Retry-After。批次最多 5 篇，整体 90 秒预算、单请求最多 15 秒，受限读取响应；没有付费模型调用
- 修复原 Crossref 两条传输路径的 `redirect: 'error'`：改为 Workers 支持的 `manual` 并明确拒绝 3xx，不跟随重定向；保留共享节流和失败释放租约

新增 HTTP 契约（均使用已鉴权工作区和 CAS revision）：

- `POST /api/discovery/enrich`，`{revision,candidateIds}` → `{state,revision,result:{checked,filledAbstracts,statuses}}`，每次 1–5 篇
- `POST /api/discovery/confirm-type`，`{revision,candidateIds,type,confirmed:true}` → `{state,revision,result:{confirmed,type}}`；这里只记录明确人工决定，不声称出版商类型自动核验

模块测试：`test-crossref.mjs`、`test-crossref-gate.mjs`、`test-discovery.mjs`、`test-literature-evidence.mjs`；接口装配及进度防伪：`test-search-api.mjs`、`test-v2.mjs`；界面契约：`test-discovery-ui.mjs`。影响映射新增索引证据模块，且 ISSN 校验影响模型/候选，Crossref 改动不能仅运行分页测试。模拟和本地 D1 通过不等于线上真实索引请求或入库已验收。

参考概念来自 [Neuroscience Bulletin](https://neurosciencebulletin.netlify.app/) 及其 [scientific-bulletin 仓库](https://github.com/Zhang-Zhaoji/scientific-bulletin)（GPL-3.0）；本切片独立实现接口与交互，没有复制该项目源码。实现依据为 [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)、[Europe PMC REST API](https://europepmc.org/RestfulWebService) 和 [NCBI E-utilities](https://www.ncbi.nlm.nih.gov/books/NBK25501/)。
