# 检索重构：设计与开源参考

核验日期：2026-11-02。本文记录本次实现取舍，不声称上游项目已被集成，亦不把项目自述的评测结果当作本系统效果保证。

## 1. 开源项目筛选

| 官方仓库 | 核验结果 | 借鉴范围 / 不采用部分 |
| --- | --- | --- |
| [Local Deep Research](https://github.com/LearningCircuit/local-deep-research) | [MIT](https://github.com/LearningCircuit/local-deep-research/blob/main/LICENSE)；当前 Python ≥3.12，LangChain/FastAPI 等后端依赖 | 借鉴学术源适配、摘要候选与全文阶段分离、请求预算和失败降级。其 Python 服务和本地模型不搬入 Workers。 |
| [PaperQA](https://github.com/Future-House/paper-qa) | [Apache-2.0](https://github.com/Future-House/paper-qa/blob/main/LICENSE)；Python ≥3.11，模型、文档解析和索引依赖 | 借鉴证据与来源分离、基于证据回答的设计。开源包主要处理用户提供的文档，不代表免费论文全文库；本次不实现其 LLM 重排/回答。 |
| [STORM](https://github.com/stanford-oval/storm) | [MIT](https://github.com/stanford-oval/storm/blob/main/LICENSE)；Python/DSPy | 借鉴先明确问题、组织检索、再综合的分层思路；多视角代理和长文生成不在本次范围。搜索适配器存在不代表相应外部服务现在可用或免费。 |
| [GPT Researcher](https://github.com/assafelovic/gpt-researcher) | 根 [LICENSE](https://github.com/assafelovic/gpt-researcher/blob/master/LICENSE) 为 Apache-2.0，但 [pyproject.toml](https://github.com/assafelovic/gpt-researcher/blob/master/pyproject.toml) 写 MIT，元数据不一致；Python ≥3.11/FastAPI/LangChain | 借鉴查询规划、并行检索、来源跟踪；不复制代码。快速入门要求模型/Tavily 密钥，开源代码不附带付费服务权限。 |
| [Open Deep Research](https://github.com/langchain-ai/open_deep_research) | MIT；Python/LangGraph；仓库标记于 2026-08-21 归档 | 仅参考研究简报与状态机设计，不作为持续维护的运行依赖。默认 Tavily 等服务仍须自行配置。 |

源码阅读参考：[LDR arXiv 两阶段检索与失败处理](https://github.com/LearningCircuit/local-deep-research/blob/main/src/local_deep_research/web_search_engines/engines/search_engine_arxiv.py)、[STORM 检索适配层](https://github.com/stanford-oval/storm/blob/main/knowledge_storm/rm.py)、[Open Deep Research 状态机](https://github.com/langchain-ai/open_deep_research/blob/main/src/open_deep_research/deep_researcher.py)。如以后复制源码，须固定提交并重新核验逐文件许可及保留声明；本次没有复制上述第三方源码，也没有为重构安装这些项目或新包。

## 2. 上传参考包的边界

静态阅读了 `litsearch-reference/extracted/litsearch/` 中的 README 和相关查询构造代码，没有运行脚本。该包提供的有用基线是：

- 同义词在概念块内 OR，不同概念块间 AND。
- PubMed 标题/摘要字段（`[tiab]`）、年份与文献类型筛选的思路。
- CSV、RIS、Markdown 和含检索日期/检索式的 JSON 日志等导出格式。

这些只是设计参考，不表示本次已实现全部筛选与导出。未核验该上传包的许可证、原始上游仓库及代码来源，因此不将其作为导入依赖或复制源。包内示例结果不是本系统实际运行结果，也不用于填充在线检索。

## 3. 选择：原生 TypeScript / JavaScript 的有界 HTTP 检索

保留现有 Vinext + Cloudflare Workers + D1/R2 架构；实现使用现有 TS/JS 工程中的原生 fetch 和确定性逻辑，不引入 Python 服务、浏览器爬虫或代理框架。

流程：**用户问题与概念块 → 可检查检索计划 → PubMed / Europe PMC / Crossref 固定 HTTP 来源 → 规范化、去重与相关性排序 → 独立临时会话 → 用户明确确认后入库**。

- **计划**：保留原问题、查询词、年份、来源和每源预算。PubMed / Europe PMC 使用各自字段语法；Crossref 是相关性文本检索，不宣称等价布尔查询。中文问题不会被悄悄当作已翻译的英文检索式。
- **网络**：仅允许实现中固定的学术 API 地址，不接受任意用户提供的抓取地址；限制超时、响应体大小与结果数量，拒绝重定向。各来源失败单独报告，不将失败伪装为零结果，也不静默换成演示数据。
- **规范化与排序**：规范 DOI、PMID 等标识，合并重复记录并保留来源记录。排序用于词面相关性，不把来源数量、引用数或排序分值标注成科学可信度。
- **会话隔离**：检索快照单独存入 D1 的 owner-scoped `research_sessions`；读取、删除和导入都限定所有者。临时会话有容量/时效上限；搜索不写资料库，也不修改旧发现池。
- **明确入库**：只接受当前用户会话中实际存在的候选 ID，并要求明确确认及逐篇 Article/Review 类型确认；服务器从保存的候选生成入库记录，而不是相信客户端回传的任意元数据。沿用资料库版本冲突保护和去重，记录查询、时间与来源 provenance。
- **保留历史**：原资料库与旧候选池均保留；不会因开启新检索、会话失败或临时记录过期而删除旧候选。删除临时会话也不删除已经导入的文献。

## 4. 元数据、摘要与证据不是一回事

- 标题、作者、年份、DOI、期刊、出版类型属于**元数据**。
- 只有来源实际返回摘要时才标为摘要可用；缺失摘要不能被模型补写成原始摘要。
- 摘要存在不等于取得全文；本次不下载/解析论文全文，R2 中没有因检索自动产生全文附件。
- 文献类型标签或用户确认是分类/入库信息，不是对研究质量和结论的验证。
- PubMed 与 Europe PMC 的 MED 记录可能来自同一底层记录，不能当作两份独立研究证据。
- 多源字段一致只能说明元数据相互吻合，不能证明论文结论正确。具体科学主张需要后续定位到实际摘要/全文证据再审阅。

## 5. 非目标与验收边界

本次不是 LLM 深度研究代理：不生成伪造的自动翻译、证据摘要或综合结论；不配置模型密钥，不接入付费搜索，不绕过论文访问权限。也不宣称系统性综述的穷尽检索：当前为有数量上限的首批检索。新模块验收应覆盖查询计划、来源失败/部分成功、跨源去重、owner 隔离、明确入库、版本冲突，以及旧候选/资料库不被搜索改写；模拟测试通过与真实外部来源可用性须分别说明。

## 6. 本轮验证记录（2026-11-02）

- 完整自动化回归：405/405 通过，TypeScript 检查及生产构建通过。测试涵盖 492 条旧候选保持不变、搜索不修改资料库版本、会话所有者隔离、容量并发控制、过期与失败、混合 DOI/PMID 去重及冲突、人工确认与版本冲突。
- 公开接口只读实测：`porcine AND heparanase`，每源最多 5 篇。首轮 PubMed、Europe PMC、Crossref 均返回结果，15 条来源记录去重为 10 条；其中 7 条具有来源实际返回的摘要。Crossref 的文本查询总命中远大于学术布尔查询，不能视为等价检索。
- 严格元数据校验后的复测：PubMed 和 Europe PMC 成功，Crossref 达到 10 秒超时；系统保留其他来源结果并如实报告单源失败。没有把超时标成零命中，也没有把这次调用称为全部来源通过。
- 本地真实应用预览因登录配置不可用未进入工作台。另行采用独立、明确标为模拟数据的本地浏览器交互夹具；它不改变生产鉴权，不包含用户数据、不连接外部接口，不等于生产端到端验证。
- 本轮尚未发布；生产数据库未应用新迁移，真实线上新搜索及导入流程须在明确批准发布后继续验证。

浏览器模拟交互验证通过：首次从知识节点带入问题、可编辑检索计划、部分失败与空结果区分、逐篇确认入库、版本冲突与读回不一致、检索中导航及临时历史删除取消/确认。桌面未见横向溢出；移动视口未测试。检索页已隐藏与本页无关的固定资料库搜索框。
