# Windows 原生运行时验收清单

本清单记录源码检查和本地修复，不代表已经生成或验收 Windows 安装包。检查起点为历史远端提交 `7a279d0e6e143dbcd5ef52ea780969aa39fbdcc6`；后续本地重建不等同于此前未推送提交的逐字恢复。

## 已修复的打包边界

- 应用、准备脚本和打包后检查共用隔离环境。仅保留必要系统路径，以及 Windows 的 `USERPROFILE`、`HOMEDRIVE`、`HOMEPATH`。不继承模型密钥、代理、`PYTHONPATH`、启动钩子或自定义缓存配置。
- Windows Python 不使用 `HOME` 解析用户目录。原白名单遗漏 Windows 用户目录变量，会影响调用 `Path.home()` 的依赖路径，包括未指定索引目录的 PaperQA 设置。不能据此声称每个导入都会失败。
- `-I` 会忽略 `PYTHON*` 环境变量，现用显式 `-B`、`-u` 控制字节码和缓冲。
- 新运行时在相邻临时目录准备，导入、桥接和清单检查通过后才替换原目录。正常提升失败时尝试回滚；中断后留下的备份不会被清理代码删除。Windows 的目录锁定、杀进程中断和回滚行为仍需实测。
- 构建配置检查固定 CPython 来源、版本、SHA256、架构、系统前提、当前 requirements 与桌面 constraints 哈希、必要文件、隔离导入路径和依赖清单。仅存在 `runtime-manifest.json` 已不足以通过。此检查不等同于逐个校验全部 wheel 文件的内容。
- 准备阶段及打包后检查均使用与应用相同的环境启动，并检查原生模块导入和 stdio `ready`。打包后检查从实际 `app.asar.unpacked/python/bridge.py` 和资源目录运行。

## 桌面专用 PyMuPDF 基线

`desktop/scripts/desktop-runtime-constraints.txt` 固定 **PyMuPDF 1.28.2**，不改动共用服务的 requirements。准备脚本通过 `-c` 使用这一约束，并将其副本及 SHA256 写入运行时。构建与打包后检查拒绝旧约束、错误的实际安装版本，以及意外出现的 `onnxruntime`、`onnxruntime-gpu`、`pymupdf-layout`、`pymupdf4llm`。此单包约束仍不是完整依赖锁文件。

选择依据与检查结果：

- [PyPI 1.28.2 元数据](https://pypi.org/pypi/pymupdf/1.28.2/json) 标明 Python >=3.10，无额外必需分发包；审核时未撤回。
- 已下载并校验 `pymupdf-1.28.2-cp310-abi3-win_amd64.whl`。该 abi3 标签适用于 CPython 3.12 x64，文件 SHA256 为 `ebd244918798502d7b4504c90410d1711a4d7675a32584ca30f1bab419ecbffe`。
- 检查 wheel 未发现 ONNX/PT/PTH/Safetensors 模型资产。其原生 DLL 仍引用 `MSVCP140.dll`，下节系统前提仍然适用。
- Linux CPython 3.12 的独立工作区环境已按 requirements + 桌面 constraints 安装，用于导入、桥接、mock HTTP 研究与 PDF 读写回归。没有安装到系统 Python，也没有调用付费模型。
- 带此约束的 CPython 3.12 / win_amd64 二进制 wheel 下载解析成功，103 个 wheel，约 80.9 MiB；未出现上述四类 ONNX/layout 分发包。逐个文件名、大小和 SHA256 见 [wheel 检查记录](verification/windows-wheel-audit.json)。Linux 主机上的跨目标解析不完整模拟 Windows 环境标记，不能当作 Windows 锁文件或 DLL 执行验收。
- 作为对照，未加约束的解析选择了 PyMuPDF 2.1，下载 111 个 wheel，约 138.9 MiB，并引入 ONNX/layout 分发包及模型文件。该路径没有作为桌面运行时基线。

PyMuPDF 1.28.2 的 wheel 元数据声明 **GNU Affero GPL 3.0 或 Artifex 商业许可双许可**。保留 LICENSE/dist-info 并不自动满足所有分发条件；对外分发前须审查适用许可和源代码义务，或确认合适商业许可。这里没有作出法律合规结论，也没有购买或接受新许可。

## Microsoft VC++ 系统前提

已审核的 PyMuPDF 1.28.2 和未约束解析得到的 2.1 Windows wheel 均依赖 `MSVCP140.dll`。2026-11-05 检查到的 PyMuPDF 2.1 x64 wheel 的 `_extra.pyd`、`_mupdf.pyd` 和 `mupdfcpp64.dll` 均引用该 DLL。wheel 与固定的 CPython 3.12.10 embedded ZIP 不包含同名 DLL。NumPy 所带的哈希命名副本不应当视作这一依赖的替代品。

验证脚本会先检查能否加载 `MSVCP140.dll`，缺少或无法加载时明确失败。DLL 存在仍不等于版本兼容，后续真实 PyMuPDF 导入必须通过。清单明确记录此系统前提；脚本不会安装 Redistributable、复制系统 DLL 或捆绑未经核验的许可证。

需要使用与应用架构匹配的 **Microsoft Visual C++ v14 x64 Redistributable**。Microsoft 要求运行库版本不早于构建依赖所使用的 MSVC 工具链；本项目尚未验证一个精确最低版本，不能承诺旧版本可用。

- [Microsoft 官方版本及下载说明](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)
- [Microsoft 官方最新受支持 x64 下载入口](https://aka.ms/vc14/vc_redist.x64.exe)
- [PyMuPDF 官方 DLL 加载问题说明](https://pymupdf.readthedocs.io/en/latest/installation.html#problems-after-installation)

安装此系统前提需由测试设备所有者批准。不得关闭 SmartScreen、防病毒或其他安全防护。带开发工具的 Windows CI 通过不证明干净用户电脑已具备此运行库。

## 仍需完成的 Windows 检查

1. 在 Windows x64 上从本次源代码构建。准备脚本成功后，用同一个嵌入式 Python 执行完整 mock HTTP 测试，不使用真实 API 密钥。
2. 运行 Electron GUI 冒烟测试和 NSIS 构建，再执行 `node desktop/scripts/verify-windows-package.mjs`。源目录检查不能替代实际资源路径检查。
3. 在不依赖开发机 Python、pip、PATH 包或已有模型缓存的干净 Windows 测试机上验收。先确认缺少 VC++ 时有清晰失败，再由设备所有者决定是否从官方来源安装前提并重测。
4. 检查含空格和中文的用户目录与安装目录、非管理员启动、安装目录不可写、卸载保留数据、重装与升级、失败回滚和中断后的备份恢复。
5. 检查实际安装后的 GUI、SQLite、系统密钥保护、PDF worker、原生研究状态。完成一次不付费的完整研究回归后，再按另行授权验证真实服务。
6. 固定并核验完整 Windows 依赖锁文件及 wheel 哈希，完成运行时安全更新、第三方许可和代码签名检查。当前范围和传递依赖仍可变化。

## 证据范围

- 固定 [CPython 官方 embedded ZIP](https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip) 的 SHA256 已重新核对，与运行时规范一致。
- [Python 官方 Windows 用户目录规则](https://docs.python.org/3.12/library/os.path.html#os.path.expanduser) 说明 Python 3.8 起不再使用 `HOME`。
- JavaScript 单元测试中的进程与 DLL 结果部分为受控测试替身。PowerShell 测试仅检查源码约束，不代表执行过 Windows 回滚。
- Windows wheel 文件存在、跨平台 wheel 解析成功、Linux 导入成功、Windows 原生导入通过、干净安装机验收是不同层级，必须分别记录。
