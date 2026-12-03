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
