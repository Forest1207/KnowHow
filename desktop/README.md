# 知域 KnowHow 本地桌面预览版

这是独立的 Electron 桌面入口，复用仓库现有 UI、聊天与研究 API，替换云端身份、数据库和附件存储适配层。不是另做一个简化聊天页面，也不是把云端服务部署到新地址。

**状态：源码与 Windows 构建流程预览。尚未完成 Windows 安装、启动与实机回归验证；不能把本目录视为已交付、已签名的 Windows 安装包。** 手动工作流成功后才会生成下载产物，且仍需人工验收。工作流不会自动发布 Release 或部署云服务。

## 本机与联网边界

- 本地 SQLite 保存资料、笔记、设置及历史对话，附件保存在本地文件目录。已有资料的阅读与整理不需要云端数据库。
- 复用现有聊天、分阶段研究进度、历史会话、附件阅读和引用交互；模型回答目前完整返回，不提供逐字流式输出。能力仍以各服务配置及实际验证结果为准。
- 模型推理仍调用用户配置的公网 HTTPS 模型服务。桌面版使用操作系统 DNS，并在实际连接前重新校验、固定公网 IP；不再强制依赖 Cloudflare/Google DNS-over-HTTPS。相关问题、上下文、所需附件内容可能发送给所选服务，产生该服务的费用。文献检索与全文获取也需要联网。
- 当前不支持 Ollama、localhost、局域网模型地址或离线本地 LLM，不承诺完全离线分析。
- 本地研究引擎使用原生 LangGraph、PaperQA，以及仓库中保留来源与许可证的官方 Stanford Biomni ToolRetriever 组件。不是完整 Biomni A1/E1，也没有任意 Python、终端、生成代码执行工具。
- 不下载 GPU 模型权重、完整科研软件环境或生物医学数据库。无需购买新云服务器；构建平台与模型 API 的费用仍取决于自己的账户方案。
- 本地 HTTP 服务只监听回环地址，并校验桌面请求凭证；Python 通过 stdio 通信，网络请求经 Node 层代理。这是针对可信打包代码的防护，不是任意恶意代码的通用沙箱。
- 不自动导入、迁移或同步已有云端数据，也不实现多设备同步。仓库代码同步与个人资料同步是两件事。

## 内置浏览器与全文

- 桌面内置浏览器使用独立的 Electron WebContentsView，可输入网址、后退/前进、刷新、停止和继续在网页内操作，不再依赖 iframe 是否允许嵌入。网页仍受原站点安全策略限制；不取消 TLS 或网站安全限制。
- 仅允许公网 HTTPS 443；浏览器流量经本机认证代理校验 DNS 与目标地址，拒绝回环、局域网、混合公网/私网解析及直连回退。浏览器会话与资料库、模型密钥隔离；网页没有 Node、本地 API 凭证或预加载脚本权限，额外设备/剪贴板权限默认拒绝。
- 网站登录 Cookie 保存在独立本机会话，可在网站规则允许时继续浏览。受限弹窗/第三方登录、非标准端口或额外权限需求可能不兼容；需要时可主动选择“在系统浏览器打开”，经确认后交给系统浏览器。不要把内置浏览器登录状态当作全文自动下载权限。
- 文献条目中的“下载开放获取全文”按 DOI、PMID、PMCID 或 arXiv ID 查找公开 PDF，保存为本机附件并可用现有阅读器打开。自动下载不使用网站登录 Cookie、不绕过付费墙。限制 20 MiB，校验 PDF 文件头，支持取消、哈希查重和错误提示，下载期间的其他资料修改不会被旧状态覆盖。
- 网页主动触发的 PDF 下载另走原生确认与“另存为”窗口，只接受实际 PDF 并限制大小。下载不会自动导入资料库；如需分析，将保存的 PDF 添加为附件。非 PDF 文件下载不开放。

## 数据与备份

数据位于 Electron `userData` 下的 `workspace`。Windows 通常为 `%APPDATA%\KnowHow\workspace`，开发模式名称可能不同，请根据实际应用名确认。

退出应用、确认进程停止后，备份整个 `workspace`，不要只复制 SQLite 文件；数据库辅助文件、附件与受保护密钥文件需要一起保留。资料与附件本身不等同于全盘加密，请保护备份访问权限。

API 密钥通过系统安全存储保护的密钥加密。**受保护密钥文件绑定系统/用户环境，复制到另一台电脑或重装系统后可能不能解密，需要重新填写 API 密钥。** 解密失败时仍可打开资料和历史，界面会提示“密钥待恢复”。从提示或账户菜单的“本机运行状态 / 密钥恢复”进入，确认后先备份旧受保护密钥及加密服务配置，再建立新密钥；之后逐个编辑 AI 服务，重新输入 API Key。取消或备份失败不会静默清除原件。未重新填写的服务不会把旧密文当作可用密钥。

备份保存在工作区的 `key-recovery-backups`，其中没有明文 API Key；保留它们直到你确认不再需要恢复旧环境。整目录备份不构成跨机器密钥解密保证。当前没有自动资料备份、资料恢复向导或云同步。卸载配置默认保留应用数据，仍建议卸载前自行备份。

## 开发运行

需要 Node.js 24、npm；完整 Windows 引擎准备另需 Windows x64、CPython 3.12 x64 与 pip。以下从仓库根目录运行：

```sh
npm ci
npm ci --prefix desktop
npm --prefix desktop run build
node --test desktop/tests/*.test.mjs
npm --prefix desktop start
```

构建复用原 UI、后端与仓库已有的 PDF.js/字体资源，只生成桌面专用产物，不重写云端源文件。没有 Python 环境时部分原生引擎测试会明确跳过，因此仅看到测试命令成功不代表完整引擎通过。

## Windows 完整预览包

在 Windows x64 PowerShell 中，从仓库根目录执行以上安装和构建命令，再运行：

```powershell
./desktop/scripts/prepare-windows-runtime.ps1
$env:KNOWHOW_TEST_PYTHON = (Resolve-Path desktop/vendor/literature-runtime/python.exe).Path
node --test desktop/tests/*.test.mjs
# 只有测试通过才继续打包
Push-Location desktop
npx --no-install electron tests/electron-smoke.mjs
# 只有 Electron 冒烟测试通过才继续
npx --no-install electron-builder --config scripts/windows-builder.cjs --win nsis --x64 --publish never
Pop-Location
node desktop/scripts/verify-windows-package.mjs
```

`windows-builder.cjs` 是包含 Python 的完整打包配置，`npm --prefix desktop run dist:win` 使用同一配置并要求先准备运行时。产物位置为 `desktop/release/KnowHow-0.1.0-x64-setup.exe`（文件名版本随 package.json 更新）。

运行时固定在 `desktop/vendor/literature-runtime` 准备；安装包复制到 `resources/literature-runtime`，服务源码复制到 `resources/literature-agent`。桥接脚本从 ASAR 解包后执行。开发运行时使用上述固定 vendor 路径与仓库服务源码；缺少运行时则不会启用原生文献引擎。不会从用户 PATH 自动寻找或下载 Python。

脚本下载 python.org 官方 CPython 3.12.10 x64 embeddable ZIP，并验证固定 SHA256：

`4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3`

这是明确固定的兼容性基线，不代表最新安全补丁版本；正式发布前需要评估更新运行时及依赖安全修复。构建 Python 将现有 `services/literature-agent/requirements.txt` 安装到隔离目录，仅接受 Windows wheel，保留许可证、包元数据和依赖清单。桌面专用 constraints 固定 PyMuPDF 1.28.2，避免自动引入 2.x 的 ONNX/layout 模型栈，不改动云端共用 requirements。构建会拒绝意外出现的相关模型包。其余范围及传递依赖尚未形成完整带哈希锁文件，不能宣称完全可复现构建。缺少 wheel、依赖冲突或原生导入失败时构建会停止，不以缺少引擎的产物冒充完整包。准备脚本在临时目录验证后才替换旧运行时；打包前校验来源、架构、当前依赖配置哈希和必需文件。

部分原生依赖需要 Microsoft Visual C++ v14 x64 运行时（MSVCP140.dll）；CPython embeddable ZIP 不包含该 DLL。构建与打包后的导入检查会明确报缺少前置条件，不自动安装或从机器复制系统 DLL。请按[微软官方说明](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)在 Windows 测试环境中处理。当前安装器不是“无任何前置条件”的独立包。PyMuPDF 使用 AGPL/商业双许可，对外分发前还需核实许可及源代码义务。必须在干净 Windows 上完成[发布验收清单](WINDOWS_RELEASE_CHECKLIST.md)。

工作流只对独立构建分支 `desktop/windows-build-20261106` 的 push 自动触发，不修改 main、不触发 PR 工作流。`workflow_dispatch` 保留，但新工作流的手动入口仍需以后另行注册在默认分支。也可直接在 Windows 执行上方命令。仅仓库读取权限，不需要模型 API 密钥。额外的公开 HTTPS/OA 下载诊断不调用模型，诊断失败单独记录，不冒充真实网络验收通过。测试使用 mock HTTP，不进行付费模型调用；Actions 费用仍取决于账户额度。通过后下载 `KnowHow-Windows-x64-preview` artifact，包含安装包、运行时来源与依赖版本清单。

## 发布前验收与已知限制

- Windows 流程尚待实际运行确认。Linux 上的代码测试不能替代 Windows DLL、安装器或 Electron GUI 验证。
- 安装包未代码签名，Windows 可能显示未知发布者或 SmartScreen 提示。不要为运行它关闭安全防护；先核对来源并等待签名版本，或在隔离测试设备上按组织安全流程验证。
- Electron 冒烟测试检查系统密钥存储、真实页面渲染、桌面请求凭证、关闭 Node 集成与 PDF worker；打包后检查验证实际资源目录中的 Python 桥启动。这些测试不替代安装后人工 GUI 验收，也不使用真实模型；需另外在自己的服务账户下验证完整聊天回答、中断状态、全文研究、引用、附件阅读与重启后的历史记录。
- 启动后通过“运行状态”确认 SQLite 本机存储及文献 Agent 状态。缺少/启动失败的 Python 引擎不得视为完整研究能力已启用。
- 桌面网页面板使用上述隔离内置浏览器；“在系统浏览器打开”明确显示交接、取消和失败状态，不假定外部窗口仍然打开。真实网站登录、下载及 Windows WebContentsView 布局仍需实机验收。
- PDF 当前提供阅读与现有原文引用查看，不包含 PDF 高亮/批注编辑或批注写回。剪贴板按钮的 Windows 权限兼容性仍待实机验证；当前权限策略保持拒绝额外权限，不能声称所有复制按钮已经在桌面验证。
- 当前不提供自动更新。后续版本仍需手动构建/安装，升级前备份数据。不要将个人数据、API 密钥、运行时目录或本地 smoke 测试材料提交进 Git。
