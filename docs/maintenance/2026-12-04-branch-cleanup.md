# 2026-12-04 分支整理

基线：`8b25b58`。保留最新文案精简与 React 模块结构。

## 合并内容

- PR #7：阅读器翻页、搜索、缩放快捷键，分层 Escape、下载进度、最近阅读文档恢复和页码输入交互。
- 修正原 PR 在原生 dialog 中快捷键失效、无 Content-Length 时不显示进度的问题。
- 恢复完整会话 JSON 导出，阅读器阴影使用共享样式变量。
- 白板直接导出的测试与最新取消确认框的交互同步。

## 远程分支清理清单

| 分支 | 清理前提交 | 理由 |
| --- | --- | --- |
| `chore/dead-code-cleanup-and-windows-build` | `544705791000ce31379a422871c69c2a1ef3e80f` | PR #5/#6 已合并；后续 DPR 修复在 main 中已有等价实现 |
| `docs/tighten-language` | `fdb9804c5f23118d498833579680eb987aae0b1f` | 已包含在 main |
| `feat/reader-ux` | `99729eeea2401ca5425e3ab7151713f68839e59f` | PR #7：迁移至当前阅读器模块后合并 |
| `feat/research-project-workflow` | `848f56b418115044e9f0a36df115bb34252c038c` | 已包含在 main |
| `fix/canvas-save-and-research-citations` | `347e13fd8848320aab2be82f946baa04ea27fd72` | PR #2：实现已通过 2b13272 纳入 main，此次补记合并关系 |
| `refactor/modes-cleanup` | `610ac6f4da27f61acf713809a16db65b92f033f6` | PR #1 已合并，后续架构已替代该分支 |
| `refactor/react-workbench` | `286e16436aeb7b1e460c13050b710002d5d21988` | 已包含在 main |
| `release/v130` | `f13da300bf09521832f52deb142110643811373b` | 实现已通过 7aae637 纳入 main |
| `release/v132` | `ac819749945ec0e47593d976bc8ffca32945d122` | 实现已通过 b28f2e7 纳入 main |

保留 `main`、`desktop/local-first-preview`、`desktop/windows-build-20261106`；桌面分支仍有独立实现，不作为过期分支删除。删除前核验远程提交，使用精确 lease 防止覆盖期间的新推送。

## 验证

- TypeScript 类型检查、客户端引用检查、生产构建通过。
- 前端回归测试：721 项通过。
- Chromium 浏览器检查：54 项通过，覆盖桌面、平板、手机，无横向溢出。
- 浏览器使用本地 API/AI 固定响应，验证真实 PDF.js 阅读器；未验证线上 AI 服务。
- 本次整理不包含站点发布。
