# 文献检索服务（literature-agent）

供 KnowHow Worker 调用的 Python 服务。默认以官方 **LangGraph** 编排研究任务，直接复用 Stanford **Biomni ToolRetriever** 选择已有文献能力，由 **PaperQA2 原生智能体**执行检索、精读与回答。

## 任务编排

- 固定 `langgraph==1.2.20`、`langchain-openai==1.7.4`。直接使用官方 `StateGraph`，不依赖托管 LangSmith 服务，外部 tracing 关闭。
- Stanford Biomni `ToolRetriever` 原样保存在 `biomni/model/retriever.py`，附固定来源提交与 Apache-2.0 许可。其官方提示和选择解析直接运行，规划与工具选择共用一次用户模型请求；仅选择现有文献工具，没有 Python/R/Bash 执行、数据湖、第三方 MCP 或新增权限。
- 图为任务规划 → 原生研究 → 原文证据检查 → 必要时一次针对缺口的补查 → 完成。规划目标必须是用户问题的原文子串；审查引用必须来自实际原文片段。模型判断相关性/覆盖度不等于研究结论得到全面语义核验。
- 两次原生研究共用同一请求的 Docs、文献身份、已读原文与引用注册表，问题和总时间预算不重置。补查只在前轮已确认完成、仍有用户所问的证据缺口且预算允许时发生；超时/模型调用结果不确定不会触发付费重试。
- 运行中通过现有 job GET 返回白名单进度事件（阶段、轮次、已读数量、目标数量），不返回私有推理、提示、内部分段或凭据。侧车总模型调用数包含规划和审查；无 usage 的请求不会标作完整已知用量。
- 本版无 checkpoint 或长期研究存储。仍是单实例内存 job，重启不能续跑、终态保留十分钟。刷新恢复已有 job 不等于持久断点恢复。模型配置和 API Key 仅在请求运行时使用，清理语义保留。

## 默认引擎

- 官方 [PaperQA2](https://github.com/Future-House/paper-qa) `run_agent` / `ToolSelector` 负责循环决策，官方 `GatherEvidence` 做 RCS，官方 `GenerateAnswer` 生成带来源的回答，官方 `Reset` 和 `Complete` 管理重试取证和结束。固定依赖 `paper-qa==2026.8.12`、`fhlmi==0.45.0`、`fhaviary==0.37.0`、`litellm==1.84.1`；LMI 1.x 移除了该版需要的 router API，不能让它自动升级。
- 公开版 PaperQA2 默认搜索本地文献索引。本服务通过官方环境扩展点，把此工具替换成现有联网多库检索；不替换官方证据/回答算法。工具包括 `paper_search`、`read_papers`、`citation_search`、`gather_evidence`、`gen_answer`、`reset`、`complete`。模型可按证据缺口多次搜索和取证。
- 文献身份按 DOI / PMID / PMCID / arXiv 标识核对。正式发表版与预印本的冲突标识不合并；OpenAlex 生医交叉标识须由同 DOI 的 PubMed/Europe PMC 记录佐证，PMC 正文在使用前核对 JATS 文献自身标识。
- 数据来源沿用 PubMed、Europe PMC、arXiv/ar5iv、OpenAlex，Crossref 结果由 Worker 种子带入。引用遍历复用现有 PaSa 适配器：OpenAlex / Europe PMC 可取参考文献和被引论文，ar5iv 可解析章节引用。未取得某来源数据不等于不存在相关文献。
- 全文只读取固定允许域名上的公开内容。ar5iv 暂时不可用时可尝试官方 arXiv HTML / PDF；401/403 不重试、不改道，所有请求禁止自动重定向。PDF 保留真实页号并提示公式、表格及阅读顺序可能不完整。没有全文时证据标记为 `abstract`；暂时失败不永久缓存，补齐标识或重读成功后可原子升级索引，并移除旧摘要向量与上下文。RCS 失败时保留已下载原文，不伪造相关性分数。
- 精确标识符目标先装载，默认取证限定在目标论文，相关论文不能替代目标自身参数；模型可显式选择其他已知论文作比较。相同取证问题与未改变的文献集合复用结果，新的问题方面仍执行官方 RCS。切块优先保留完整自然段，过长段落再按句子或词边界切分，并保留原文逐字内容。分段名称只留在内部索引，回答与引用展示保留真实章节名及原文，引用仍按原始 contextId 定位。最终上下文去除同一原始片段的重复 RCS 摘要，在既有 12 段预算内有界保留同章节相邻证据，避免章节多样性挤掉关键续文。官方最终 QA 同时看到 RCS 摘要、原始片段、来源类型和提取限制；这些措施减少上下文割裂，并不保证模型不会误读。
- 原生回答使用官方兼容的 8 字符 `pqac` 引用键，请求内检测并消解键碰撞，保留每次引用所对应的原始片段 ID。仅规范化完整、已验证引用键组的括号及分隔符，不猜补缺失键或改写答案语义。Worker 将论文编号转为 `[n]`，逐次核对片段归属、原文、来源类型和存储后身份。点击正文引用可查看该次引用对应的真实原文；同一论文的不同引用可对应不同段落。旧会话或回退回答没有可靠对应关系时，只显示文献级引用，不猜测逐句支持。显式把摘要称作全文的常见表述会拒绝，但这不是全面语义核验。有效原生答案直接展示，失败时保留证据并标明状态。
- 每次请求使用独立 `Docs` 和临时目录。使用 `run_agent` 而不是会自动保存答案索引的 `agent_query`，不持久化模型配置或 API Key。第三方配置/异常日志被禁用，输出只包含安全的状态、工具名和用量统计。

## 接口

- `GET /healthz` 返回默认引擎、LangGraph/PaperQA 版本、最多两轮及非持久标志，不含凭据。
- `POST /v1/jobs`：现有 Bearer 鉴权，加 `X-KnowHow-Job-Key`（Worker 对账号及 requestId 的 HMAC），返回 202。相同 key 和请求只创建一次任务；不同请求返回 409。
- `GET /v1/jobs/{key}`：短连接查询运行状态或完整结果。`DELETE` 取消并等待客户端与凭据引用清理。终态结果保留 10 分钟。任务在现有单实例内存运行，不写入持久索引；服务重启后结果可能丢失，必须显示未确认，不能自动重提。
- Worker 先保存任务句柄，再仅提交一次，之后只读轮询。连接中断后可恢复已完成任务，不再付费生成答案；账号或状态变化会停止后续操作。每条连接短于代理上限，不增加总运行预算，也不设置账号频率限制。
- `POST /v1/search`，请求头 `Authorization: Bearer $LITAGENT_TOKEN`。请求体见 `app/main.py` 的 `SearchRequest`。`engine` 默认为 `langgraph`；`paperqa2` 保留单次原生流程，`pasa` 保留旧流程用于兼容诊断。
- 返回 `papers`、`steps`、`stats` 和 `answer`。原生 `answer` 包含 `text`、`status`、`model`、`citedPaperIds`、`citationMentions`、`toolHistory`。`citationMentions` 按文本 token 顺序提供 `{paperId, contextIds}`，对应 `papers[].passages[].contextId`。全文下载步骤提供有界、无敏感信息的逐路线诊断。未核验的答案不返回可用正文；失败保留白名单错误码及仅含固定分类、计数的诊断，不含原始答案或异常消息。`stats.nativeModelCalls` 包括原生控制、RCS 和答案模型请求，不只统计控制循环。

全文下载最多 4 路并行，沿用来源间隔与 Retry-After。同步接口保留用于兼容，Worker 默认使用异步任务，避免长连接被代理截断。请求共用总时限并为最终回答保留时间；超时保留已完成结果并标记 `truncated`。这是单次资源预算，不是账号调用频率限制。Worker 传递原文总预算为 60 KB。

## 与原论文的区别

完整运行公开版 agent 不等于复现原论文的全球授权全文检索设施或评测分数。这里用现有公开来源、用户选定的 OpenAI 兼容模型和官方 `sparse` 嵌入。可选的本地开源 embedding 需要额外安装相应依赖与模型；本次不新建 GPU 服务、不更换用户模型、不额外配置凭据。RCS 分数表示问题相关性，不是研究质量；引用绑定校验不等于每句话都已通过语义核验。

## 运行

```bash
docker build -t knowhow-literature-agent services/literature-agent
docker run -d -p 8790:8790 -e LITAGENT_TOKEN=$(openssl rand -hex 32) knowhow-literature-agent
```

服务需要放在 HTTPS 反向代理之后（如 Caddy、Nginx、Cloudflare Tunnel）。然后在 Worker 中设置：

```bash
npx wrangler secret put LITERATURE_AGENT_URL    # 例如 https://agent.example.com
npx wrangler secret put LITERATURE_AGENT_TOKEN  # 与 LITAGENT_TOKEN 相同
```

未设置时，Worker 沿用内置的多库检索。

| 环境变量 | 说明 |
|---|---|
| `OPENALEX_API_KEY` | Railway 服务端环境变量；缺失时仅尝试一次公开搜索，不做 OpenAlex 引文扩展；其他来源继续检索 |
| `LITAGENT_TOKEN` | 必填，至少 32 个字符 |
| `LITAGENT_LLM_CONCURRENCY` | 并发模型请求数，默认 8 |
| `LITAGENT_EMBEDDING` | PaperQA2 嵌入模型，默认 `sparse`，不需要下载模型。可改为 `hybrid-st-multi-qa-MiniLM-L6-cos-v1`，需要另装 `paper-qa[local]` |
| `LITAGENT_ALLOW_PRIVATE_LLM` | 仅限本地开发：设为 `1` 时允许内网或 HTTP 模型地址 |

## 安全

- 模型地址只允许解析到公网 IP 的 HTTPS 地址。
- 出站检索只访问固定域名（arXiv、ar5iv、NCBI、Europe PMC、OpenAlex），不跟随重定向。
- 用户模型 API Key 只在单次请求中使用；OpenAlex Key 只从服务端环境读取，不返回给客户端，不写入日志。
- OpenAlex 的开放获取链接只作为元数据；解析出的 PMC/arXiv 标识可进入既有全文读取和 PaperQA2 证据流程，未读取到全文时不会将摘要或链接当作全文。
- 服务不保存用户资料或答案索引；请求结束后清理隔离临时目录。

## 本地联调

`dev/stub_llm.py` 是旧 PaSa 流程的关键词桩，仅用于 `engine="pasa"` 的连接诊断；它不支持原生工具选择，不能用于验证 PaperQA2 agent 或检索质量：

```bash
python dev/stub_llm.py &
LITAGENT_TOKEN=... LITAGENT_ALLOW_PRIVATE_LLM=1 uvicorn app.main:app --port 8790
```

## 引用展示回归

在仓库根目录运行 `node scripts/test-research-presentation.mjs`、`node scripts/test-agent-progress.mjs`；安装本服务依赖后运行 `python -m unittest discover -s services/literature-agent/tests`。覆盖原始章节与内部分段名称的分离、原文及引用 ID 保留、逐次引用定位和返回、真实 Part 标题及 PDF 页号，以及真实 LangGraph/Biomni 的有界路由、预算、任务取消、并发隔离、共享 Docs、补查失败后的原文引用保留和调用统计。测试使用本地证据与模型桩，不调用外部模型。
