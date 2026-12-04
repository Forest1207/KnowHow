# 前端 UI 与交互设计改进方案

配套架构文档：[frontend-architecture-design.md](frontend-architecture-design.md)

## 1. 设计定位与原则

- **主工作区**：保持克制的黑白灰扁平排版（类似 Notion / Linear），让文献、笔记与思维图内容本身成为视觉中心。
- **弹出与切换窗口**：**统一向 macOS 悬浮窗语言对齐**（延续官网 `ui/home.html` 示例窗与 `ui/attachment-reader.css` PDF 阅读器的毛玻璃、标题栏与高光描边质感），消除工作台与各弹窗之间的割裂感。

## 2. 当前 UI 与工程缺点清单

### 2.1 视觉与设计系统
1. **字号与色彩 Token 失真**：`ui/style.css` 中 `--text-2xs`、`--text-xs`、`--text-sm`、`--text-base` 全部等同于 `14px`，列表、元信息与标签缺乏视觉层级；除 `--danger` 外缺少 `--accent`、`--success`、`--warning` 等语义色，复杂科研状态只能靠黑白灰硬撑，扫视成本高。
2. **窗口风格不统一**：`ui/home.html` 的产品示例窗和 `ui/attachment-reader.css` 的 PDF 阅读器均为 macOS 悬浮窗风格，但工作台内 `<dialog>`（设置、编辑、确认等）仍是普通白框，缺少统一的窗口样式规范。
3. **硬编码色值多、登录页脱节、暗色细节粗糙**：主样式 `:root` 外散布着 `#0a84ff`、`#6788b3`、`#f7f7f7`、`#d8d8d8` 等硬编码色值；`ui/login.css` 重复声明了 `@font-face` 且基础变量（`--ink`、`--error`、字号）与主站不一致；`public/knowhow-brand.css` 在暗色模式下直接给 `.kh-logo` 加了浅灰方块衬底，显得生硬。

### 2.2 布局与交互体验
4. **常驻骨架与底部悬浮框挤压视口**：左侧 `52px` Rail + `260px` Sidebar 固定占去 `312px`，底部 `.composer-dock` 在所有视图（含阅读/白板）中常驻悬浮，中小屏幕下主内容区偏窄，且需用 CSS 补丁垫高页面底部防遮挡。
5. **原生 `confirm()` / `window.prompt()` 破坏沉浸感**：`ui/app.js` 中约 10 处直接调用浏览器原生弹窗（彻底删除、移动附件、丢弃/删除笔记、编辑追问、重置模板等），无法适配暗色模式与 macOS 风格，同步阻塞且视觉突兀。
6. **多处 `outline: none` 破坏键盘焦点**：`ui/style.css` 至少 6 处用 `outline: none` / `outline: 0` 覆盖了全局 `:focus-visible` 且未补足替代焦点环，键盘 `Tab` 导航易丢失焦点。
7. **全量 `replaceChildren()` 重建 DOM**：`ui/app.js` 中有 42 处全量替换节点，导致过渡动画受限、滚动位置/展开态/焦点难以自然保持。

### 2.3 CSS 与 HTML 工程质量
8. **CSS 单体膨胀与补丁式堆叠**：`ui/style.css` 长达 7052 行，含 37 处 `!important`，后半段存在大量单行压缩规则与 `body[data-view=...]` 强覆盖。
9. **响应式断点碎片化与触控硬编码**：混用 13 种 `@media` 宽度断点（`480px` 到 `1450px`），部分窄屏/触控适配依赖写死的像素偏移（如 `padding-left: 112px`）。
10. **`z-index` 层级失控**：缺少分层 Token，散落 20 多种随意数值（`0` 到 `10000`），悬浮层易互相遮挡。
11. **新旧样式混杂与单行 HTML**：`ui/attachment-reader.css` 第 2 行保留了整段旧的全屏规则并与新悬浮窗规则混在同一文件中；`ui/index.html` 整页压缩成 1 行，难以进行 Diff 与审查；`ui/home.html` 中 `og:image` 与 `canonical` 硬编码了具体域名。

### 2.4 前端架构
12. **大单体脚本与状态耦合**：7 大业务域原本全部耦合在 `ui/app.js` 中共享全局可变状态（已在第一阶段升级为 ESM 打包并开始通过 React 19 逐步拆分组件）。

## 3. 改进设计方案

### 3.1 重建 Design Tokens（`tokens.css`）
- **字号梯度**：恢复清晰层级，例如 `--text-2xs: 11px`、`--text-xs: 12px`、`--text-sm: 13px`、`--text-base: 14px`、`--text-md: 15px`、`--text-lg: 16px`、`--text-xl: 20px`。
- **语义色板**：保留中性主基调，仅在状态反馈与关键引导处引入克制的语义变量（`--accent`、`--accent-soft`、`--success`、`--warning`、`--danger`），清理 `:root` 外的硬编码十六进制色值。
- **统一 `z-index` 分层**：收敛为 `--z-base`（`1`）、`--z-sticky`（`10`）、`--z-dock`（`20`）、`--z-popover`（`30`）、`--z-window`（`50`）、`--z-toast`（`80`）六个标准层级。
- **macOS 窗口 Token**：沉淀 `--win-backdrop`、`--win-bg`、`--win-titlebar`、`--win-border`、`--win-ring`、`--win-shadow` 与亮暗主题覆盖，供所有弹窗与阅读器共用。
- **共享字体与登录页对齐**：抽离 `@font-face` 与基础 Tokens，使 `ui/login.css` 与工作台保持一致的字号、色彩和暗色适配；为 `.kh-logo` 提供暗色模式透明底/反色版本，移除硬衬底方块。

### 3.2 统一 macOS 风格窗口与确认交互
- **全部 `<dialog>` 窗口 macOS 化**：
  - `searchDialog`：对齐 Spotlight / Raycast 风格的居中毛玻璃悬浮搜索条与键盘导航高亮；
  - `settings`：对齐 macOS 系统设置，左侧采用半透明磨砂导航栏，右侧采用分组卡片（延续 `ProviderPanel.jsx` 风格）；
  - `editor`、`providerEditor`、`aiConfirm`、`aiUnsaved`、`accountLink`、`invitations`：统一使用紧凑渐变/磨砂标题栏、交通灯/圆角关闭控件与对齐的底部操作栏。
- **替换原生 `confirm()` / `window.prompt()`**：封装统一的异步 macOS 风格确认框（`confirmSheet`）与输入弹窗（`promptSheet`），支持键盘 `Esc` / `Enter`、危险操作红色主按钮以及暗色模式。

### 3.3 空间与可访问性优化
- **优化 `.composer-dock` 展示策略**：在纯阅读、Markdown 笔记或白板等需要最大化画布空间的模式下，支持自动收起或折叠为右下角轻量唤起按钮，取消页面底部用于防遮挡的硬编码留白补丁。
- **收敛响应式断点**：将 13 种碎片断点统一收敛为 `640px`（移动端）、`900px`（平板/窄分屏）、`1200px`（常规桌面）三档核心断点，用 Flex/Grid 自适应替代固定像素 `padding-left` 偏移。
- **修复键盘焦点环**：移除粗暴的 `outline: none`，确保所有交互控件、输入框与画布节点在 `:focus-visible` 下拥有高对比度焦点环。

### 3.4 CSS 与 HTML 工程清理
- 清理 `ui/attachment-reader.css` 第 2 行遗留的旧全屏规则；
- 将 `ui/index.html` 格式化为可读的多行结构，便于 Diff 与审查；
- 逐步消除 `ui/style.css` 中的 `!important` 与 `body[data-view=...]` 补丁，配合架构拆分按功能域拆分为独立的样式文件；
- 将 `ui/home.html` 中的 `canonical` 与 `og:image` 域名改为构建时注入或相对/配置化地址。

## 4. 建议推进顺序

1. **Token 与公共窗口基建**：先抽离 `tokens.css`（修复字号/语义色/`z-index`/macOS 窗口变量）并统一 `login.css`、暗色 Logo 与 `:focus-visible` 焦点环。
2. **弹窗与确认框统一**：将原生 `confirm()` / `prompt()` 与现有 `<dialog>` 逐步切换为统一的 macOS 风格窗口与 Sheet。
3. **布局与代码清理**：格式化 `ui/index.html`，清理 `ui/attachment-reader.css` 旧规则，收敛媒体查询断点，并优化 `.composer-dock` 在阅读/白板模式下的空间占用。
4. **随 React 19 迁移消除 `replaceChildren()`**：结合 [frontend-architecture-design.md](frontend-architecture-design.md) 的模块拆分，逐步把高频重绘视图迁入组件化渲染与独立样式文件。


## 样式工程落实：旧画布清理

旧画布专用样式已退出工作台构建，原先夹杂在旧画布文件中的当前菜单、搜索、导航动画与白板框架规则已迁入 `ui/styles/workspace-surfaces.css`。保留原样式级联顺序，现行白板引擎仍使用独立样式。主样式生成资源减少 43029 字节（21.1%）。剩余响应式断点和分层 Token 收敛应按实际组件继续处理，不能把本次清理视为全部样式治理完成。


## 工作台浮层分层接入

现行工作台外壳、资料库菜单、收藏集菜单、笔记工具栏与右键菜单、网页菜单、研究输入区和通知已接入 `tokens.css` 的层级变量。导航侧栏使用 dock 层，遮罩与图标栏分别保持相邻的下层和上层；菜单使用 popover 层，通知使用 toast 层，跳过导航链接使用 window 层。

研究对话的输入区与窄屏文献面板使用 sticky 层内的相邻偏移，继续低于全局导航遮罩，避免展开侧栏时输入区遮住底部导航。浏览器验收增加窄屏研究对话打开侧栏后的实际点击命中检查。原生 `<dialog>` 与 Popover 继续依赖浏览器 top layer，不能用数字 z-index 替代其模态与焦点行为。PDF 和白板引擎内部的局部图层仍由专用适配器负责。


## 平板与窄分屏导航

全局侧栏、资料库列表/详情切换、笔记、研究对话、网页阅读及白板工具栏的原 760px 适配统一到 900px。`appearance.js` 的媒体查询同步调整；资料库桌面分栏的起点改为 901px，避免样式与交互判定错位。弹窗固定宽度保持原值。

浏览器检查新增 820px 平板尺寸，并在 900/901px 之间切换，校验侧栏隐藏、打开、跨断点恢复、`inert` 和 `aria-expanded` 同步。三种尺寸覆盖 30 个页面/阅读器检查。组件内部其余断点仍保留，后续按布局内容继续收敛。

资料库和研究对话样式内剩余的旧 Canvas 规则已清理，主样式再减少 10546 字节。设置窗口加入三种尺寸的深浅色切换与页面切换验收；真实账号关联和 AI 配置写入不属于固定数据浏览器测试。


## 本轮交付状态

当前组件重构及本地验收已完成，完整范围见架构文档的“全组件重构验收状态”。当前业务界面、辅助表单与专用渲染适配层已有明确边界；共享字号/颜色/窗口/浮层变量已接入，工作台导航与页面在 900px 分界保持一致。此前章节的“缺点清单”保留为原始设计依据，不代表当前代码仍逐项存在相同问题。

712 项前端测试与 36 项真实 Chromium 检查通过，覆盖桌面、平板和手机尺寸。真实 AI、在线原文、多人协作以及发布部署仍需在对应服务环境验收。内部响应式断点和残余重复 CSS 的进一步收敛属于后续工程改进。

## 原地提问与样式收敛补齐

“问问资料库”恢复为当前页面的非模态研究面板，复用既有研究会话和恢复机制；保留原页内容与草稿，切页关闭，Escape 恢复入口焦点。工作台功能样式的断点已统一到 640/900/1200px（901px 为桌面互补边界），功能样式内颜色通过 Token 引用，笔记返回工具栏移除固定占位。原文纸张/标记和白板引擎内部样式保持独立。详见 frontend-ui-implementation.md；这些实现与本地测试不代表真实线上 AI 已完成验收。
