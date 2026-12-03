# 前端架构与重构设计

## 现状与问题

当前工作台前端位于 `ui/`，通过 `scripts/sync-ui.mjs` 打包后输出至 `public/` 与 `lib/ui.ts`、`lib/login-ui.ts`、`lib/home-ui.ts`：

- **单文件经典脚本拼接**：`scripts/sync-ui.mjs` 通过字符串替换将 `ui/projects.js`（约 36 KB）、`ui/whiteboard.js`（约 6.5 KB）和白板构建产物直接拼入 `ui/app.js`（约 479 KB，3,635 行），并手工重写部分动态 `import(...)` 路径，缺乏作用域隔离与按需拆包能力。
- **全局可变状态耦合**：`ui/app.js` 顶部集中声明 `state`、`revision`、`busy`、`view`、`collection`、`selected`、`detailTab` 等模块级变量，各视图函数直接读写并触发全量 `render()`。
- **首屏全量解析**：资料库、知识域、思维图、文献检索、AI 对话、Markdown 笔记、Excalidraw 白板与内置浏览器全部打入同一首屏脚本。
- **单文件样式膨胀**：`ui/style.css` 约 232 KB，主题变量、基础骨架与各模式页面样式混在同一文件中。

## 目标架构

保持原生轻量外壳与服务端状态契约不变，将前端拆分为**外壳 + 中心 Store + 按模式懒加载的功能模块**：

```text
ui/
  index.html                 # 使用 <script type="module"> 引入主入口
  main.js                    # 外壳初始化：Rail、Sidebar、Store、Hash 路由分发
  core/
    store.js                 # 基于 EventTarget 的状态与并发队列管理
    api.js                   # 统一 fetch、x-pkm-user、409/401 处理
    dom.js                   # DOM 辅助、搜索高亮与纯函数工具
  components/                # 通用弹窗 (<dialog>)、通知条、表单校验
  features/
    library/                 # 资料库、收藏集、拖拽与回收站
    topics/                  # 知识域
    map/                     # 思维图 / JSON Canvas
    research/                # 文献检索与持久 AI 对话
    projects/                # 研究项目工作流
    notes/                   # Markdown 笔记 (Alt+6)
    whiteboard/              # Excalidraw 白板挂载
    web/                     # 内置浏览器
    settings/                # 设置与账户弹窗
  styles/
    tokens.css               # :root 设计变量与深浅色主题覆盖
    base.css                 # Rail、Sidebar、Dialog 与通用排版
    features/*.css           # 按功能模块拆分的页面样式
```

## 关键设计

### 1. 构建链路替换（ESM + Vite / esbuild）

- 将 `ui/index.html` 的 `<script src="app.js"></script>` 改为 `<script type="module">`。
- 用仓库已有的 Vite / esbuild 对 `ui/main.js` 做原生 ESM 打包、内容哈希命名与动态 `import()` 代码分割，替代 `scripts/sync-ui.mjs` 中的 `// @project-ui`、`// @whiteboard-ui` 与正则路径替换。
- 保留 `scripts/sync-ui.mjs` 将最终 HTML 注入 `lib/ui.ts`、`lib/login-ui.ts`、`lib/home-ui.ts` 以及复制 `pdfjs-dist` 静态资源的职责。

### 2. 状态分层与并发收口

将分散在 `ui/app.js` 顶部的全局状态拆为三层，通过 `EventTarget` 订阅更新：

- **工作区数据层**：`workspace`、`revision`、乐观并发写队列与 Undo/Redo 栈。所有写入统一经 `mutateWorkspace()` 发出，集中处理 `revision` 递增、`409` 冲突提示与租约失效重绑定。
- **会话权限层**：`sessionUser`、`sessionEpoch`、`sessionExpired` 与 `x-pkm-user` 请求头注入。
- **UI 路由层**：`view`、`collection`、`selected`、`detailTab` 及 `location.hash` / `sessionStorage` 同步。

### 3. 按工作模式懒加载

按 `ui/app.js` 现有的 7 个工作模式（`organize` / `topics` / `map` / `discover` / `read` / `notes` / `web`）切分边界：

- 首屏仅加载外壳（Rail、Sidebar、Store、路由分发）与当前激活的视图模块。
- `notes` 编辑器、`whiteboard`、`attachment-preview.mjs`（PDF.js）等重型模块通过动态 `import()` 在首次进入对应模式或打开附件时加载。

### 4. 样式拆分

- 保留 `ui/style.css` 顶部的 `:root` 设计变量体系，抽离为 `tokens.css`（颜色、字号、圆角、阴影、布局宽度与深色主题覆盖）与 `base.css`。
- 各功能域样式随 `features/*` 模块按需引入或由构建工具统一打包并生成哈希。

### 5. 纯逻辑抽离与类型检查

- 将不依赖 DOM 的纯函数（如 `searchHitRanges`、`evidenceSearchTerms`、`libraryDropAction`、撤销重绑定逻辑）抽离到独立 `.mjs` / `.ts` 模块（与 `lib/canvas-shapes.mjs`、`lib/canvas-geometry.mjs` 一致）。
- 纳入 `tsc --noEmit`（`npm run typecheck`）检查并补充单元测试，保证视图拆分期间不破坏并发与交互契约。

## 渐进迁移顺序

1. **抽离纯逻辑与 API 客户端**：先将纯函数与 `fetch` 封装从 `ui/app.js` 移出，建立类型检查。
2. **接入 ESM 构建**：改造 `scripts/sync-ui.mjs` 使用 Vite / esbuild 打包，保持单一入口行为不变。
3. **引入中央 Store**：将 `state`、`revision`、`session*` 迁入 `core/store.js`，逐步替换全局读写。
4. **按模式拆分视图与样式**：优先拆出独立性强的 `notes`、`web`、`whiteboard`、`projects`，再拆 `library` 与 `research`。
5. **局部组件化**：对流式 AI 对话、笔记编辑器等高状态复杂度视图，按需采用局部 DOM 更新或独立 React 19 挂载点（复用仓库已有的 React 19 依赖）。

## 本轮落地（基于 41452f2，承接 bc76f92）

入口为 `ui/main.js`，由 esbuild 构建 ESM 分块。资料库、研究项目、研究对话、笔记、网页阅读与白板视图入口位于 `ui/features/`，通过动态 import 加载；不再拼接 `projects.js` 和 `whiteboard.js`。白板引擎仍在进入白板时加载。生产脚本、动态分块和 CSS 均使用内容版本，源文件与生成资源一起提交。

`core/store.ts` 分开管理工作区数据、登录会话和路由，提供稳定快照及批量订阅通知。React 导航与 AI 服务面板订阅所需状态；研究对话的重命名、编辑重发与删除使用 React 异步对话框，账号变化会关闭对话框。原 API 的用户标识、会话过期、revision 冲突及能力协商保留在 `core/api.js`。

`core/feature-loader.ts` 合并同一模块的并发加载，支持失败重试，并在页面或账号改变时丢弃旧的渲染请求。AI 服务配置和测试使用独立任务通道，不再持有工作区写入锁；文献和项目的工作区保存仍保留现有 revision 保护。

CSS 拆到 `ui/styles/`，按原顺序编译以保留层叠关系。公共组件沿用全站字体和主题变量。本轮没有更换整站视觉规范，也没有整体引入另一套组件库。

### 已迁移边界与后续工作

这是一轮渐进迁移，并非全站 React 重写。`app.js` 仍负责共享编辑器、部分视图控制器及旧数据兼容逻辑；功能模块通过显式 `featureHost` 访问这些逻辑。笔记组件已在下一轮继续拆分（见下文）；阅读助手、证据图与更多表单仍需继续提取为独立组件。原有 CSS 中的重复规则尚未全面合并，工作区写入锁也尚未全部拆为资源级任务通道。

### 验证

- `npm run check:frontend`：状态隔离、任务互斥与失败释放、异步加载与账号切换、React 导航键盘交互、对话框取消、API 失效与冲突处理。
- 工作台启动测试使用 Happy DOM 与明确的 API 测试数据，覆盖构建产物启动及资料库、笔记、项目、研究对话和网页阅读的路由切换。它不代表真实 AI 调用、PDF 或白板引擎的浏览器验收。
- 必须运行 `npm run typecheck`、`npm run check:client`、`npm run build`。先构建再运行启动测试，以检验最新生成资源。
- 本轮 Cloud 浏览器初始化失败，视觉布局、实际登录与真实服务端往返仍待浏览器验收；不能把 DOM 测试视为站点端到端测试。


## 笔记组件迁移

`features/notes/markdown.mjs` 独立提供块解析与字数、标题等纯逻辑；`markdownView.js` 负责安全 DOM 渲染和原文引用；`editor.js` 负责编辑、输入法、草稿恢复、自动保存、冲突处理、文件列表与大纲。笔记的可变状态归入 `state.ts`，通过显式运行时接口与工作区交互。`app.js` 暂时保留转发函数，供白板引用、导航与页面生命周期调用；编辑器控制器目前仍为静态依赖，尚未实现文档要求的完整首屏卸载。

保存状态改为 React `NoteStatus`，保留原字体、类名和布局，并提供无障碍状态提示。删除与载入云端版本使用统一异步对话框；提交前复核账号、笔记、输入代次和工作区版本，防止确认等待期间发生的变化被覆盖。

新增 7 项笔记专项测试，覆盖 Markdown 解析与链接安全、输入法、保存期间继续输入、账号切换、409 冲突与过期删除确认。构建产物启动测试还覆盖带正文笔记的预览、源码切换和 React 状态显示。当前共 15 项前端测试通过；这仍是测试数据下的 DOM 验证，不代表真实服务端或视觉验收。

### 全组件重构进度

| 范围 | 当前状态 | 未完成部分 |
|---|---|---|
| 外壳与公共组件 | React 导航、异步对话框，状态与 API 分离 | Sidebar 与剩余表单 |
| 笔记 | 解析、渲染、编辑控制器、状态分离；React 保存状态 | 移除转发层、控制器按需加载、视觉验收 |
| 资料库与项目 | 视图入口按需加载；资料库列表、草稿与详情控制器独立 | 项目内部组件与共享写入流程 |
| 研究对话 | 独立会话 Store、恢复与提交控制器；React 历史列表、引用与生成过程组件 | 消息列表、输入区和候选文献 UI |
| 白板 | 入口与引擎按需加载 | 工具栏、研究侧栏、共享控制器边界 |
| 阅读助手与证据图 | 现有独立阅读模块 | 内部组件拆分、状态边界与集成验证 |
| 设置与账户 | React AI 服务、配置表单、模板面板、登录方式和邀请列表；控制器独立 | 设置导航、模板输入组件与状态归属收口 |
| 前沿追踪与网页阅读 | 网页阅读入口已拆分 | 追踪列表、筛选和导入组件 |

全组件重构目标保持进行中，不能把上述阶段性迁移标记为整体完成。


## 账户、邀请与通知组件迁移

`features/settings/account.js` 与 `invitations.js` 分别负责登录方式、关联表单、邀请读取和撤销流程；`AccountPanels.tsx` 提供 React 登录方式与邀请列表，保持原有类名、字体和列表结构。账户与邀请的可变状态暂由外壳通过显式接口提供，表单 HTML 暂未迁入 React。

会话失效会清空账户敏感输入与邀请列表，作废旧请求。撤销邀请使用公共异步确认框，并在确认后重新校验账户、权限、邀请状态及忙碌状态。公共通知抽为 `components/feedback.js`，独立管理关闭、Popover 和定时器，旧定时器不能隐藏新消息。

新增账户、邀请、通知与 React 渲染测试；累计 24 项前端测试通过。验证仅使用测试数据，未调用真实账户关联或邀请创建接口。类型检查、客户端检查及生产构建通过。浏览器验收重试仍因环境初始化错误失败，视觉验收未完成，未更新线上站点。


## AI 配置与模板组件迁移

`features/settings/providers.js` 隔离服务配置读取、编辑、保存、激活、测试与诊断流程；`ProviderForm.tsx` 接管表单结构，沿用原生表单校验和既有控制器。输入框使用非受控模式，避免编辑期间重渲染覆盖输入。保存时仅禁用该配置表单，密钥在发出请求前清空；会话失效会清空配置草稿并作废读取请求。

`templates.js` 隔离提示词与请求模板流程，`TemplatePanel.tsx` 复用 React 摘要面板。模板正文对话框仍由独立控制器管理，尚未转换为 React 输入组件。取消、关闭和恢复默认使用公共异步确认，确认返回后核对草稿身份、文本与会话，防止覆盖等待期间的新输入。保存继续要求提交结果与模板读回一致，再核对工作区 revision 后更新本地状态。

新增 8 项测试，覆盖表单重复挂载、密钥提前清空、配置表单独立锁定、模板取消与恢复默认、保存读回及固定规则安全渲染。累计 32 项前端测试、类型检查、客户端检查与生产构建通过。未调用真实 AI、未修改线上配置，视觉验收限制不变。


## 资料库草稿与研究引用迁移

`features/library/drafts.js` 隔离条目草稿、字段合并、保存与冲突核对，`inspector.js` 管理详情表单，`state.ts` 管理草稿缓存与保存状态。草稿同时绑定用户与会话 epoch，旧输入控件持有的草稿引用不能修改新草稿，旧会话的保存响应不能推进工作区版本。合并时保留其他操作修改的无关字段，发生同字段冲突则保留输入并停止写入。

研究对话的 `citation-model.mjs` 和 `citations.js` 独立处理引用映射与展示：只接受完整且顺序匹配的引用信息，重复或缺失片段 ID 降级为来源展示；PDF 操作只接受正整数页码。`HistoryPanel.tsx` 接管历史列表和筛选控件，更新结果时保留搜索输入节点、焦点与选区，避免整块替换。会话失效时移除旧历史面板，下一会话重新挂载。

新增 11 项测试，覆盖资料库会话隔离、字段冲突、输入法、引用定位、返回正文、PDF 参数和历史列表稳定更新；构建产物启动测试增加了文献详情字段检查。浏览器专属交互仍未验收，这些测试不代表真实 PDF 文件已打开。资料库表格、完整会话控制器与消息生成 UI 尚待继续迁移。

本轮累计 43 项前端测试、类型检查、客户端检查和生产构建通过；生成资源同步提交，线上站点未更新。


## 资料库列表与生成过程迁移

`features/library/list-model.mjs` 提供可独立测试的列表投影：筛选、排序、草稿合并及会话归属。`list.js` 负责表格、标签与条目选择，保留原有 DOM 表格、右键菜单和拖拽接入。键盘切换仍会更新详情并把焦点交还给对应行；列表没有整体转换为 React。

`features/research/process-model.mjs` 把过程记录转换为展示步骤，明确区分历史记录与实时状态，避免把历史 `running` 当成仍在执行；`process-view.js` 管理步骤、查询计划、来源和展开详情。轮询更新保留展开状态，并在用户聚焦控件时保留当前节点。

`conversation-actions.js` 隔离切换分支与编辑重发，使用对话 ID、用户、会话 epoch、研究上下文 epoch 和请求序号校验异步结果。旧响应不能覆盖新对话或较新的分支结果；编辑重发在上下文改变后不会继续提交生成。

新增 11 项测试，累计 54 项前端测试通过。构建产物测试补充了方向键选中、焦点恢复及详情更新检查。类型检查、客户端检查和生产构建通过；拖拽手势和真实浏览器视觉效果尚未验收。生成资源已同步，未推送或部署。


## 会话恢复、提交与流式协议迁移

`features/research/session-controller.js` 管理 20 个会话方法，包括发送、恢复、进度观察、任务续接、停止、服务选择与附件上传；仅通过四个视图接口更新界面。`state.ts` 接管原外壳中的 41 个可变研究状态字段，保留服务端 JSON 契约和现有请求 ID 机制。

`event-stream.mjs` 独立解析 SSE 帧，支持 LF、CRLF、跨分块 UTF-8、多行 data 和注释。续接使用最后一个有效事件 ID；过期连接返回的错误不会使新会话失效，旧停止请求不会修改新任务。恢复原结果仍通过读取与既有恢复接口完成，不会重新提交生成请求。

新增 11 项测试，覆盖重复提交、响应丢失恢复、旧响应隔离、附件上传锁保护、事件分块、游标续接及重试复用请求 ID。累计 65 项前端测试、类型检查、客户端检查和生产构建通过。测试使用模拟 API 与事件流，未调用真实 AI，也未完成浏览器视觉验收。生成资源已同步，未推送或部署。
