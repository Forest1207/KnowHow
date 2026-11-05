# 文献检索服务（literature-agent）

供 KnowHow Worker 调用的 Python 服务，直接使用两个开源项目：

- **PaSa**（[bytedance/pasa](https://github.com/bytedance/pasa)，Apache-2.0）：沿用它的智能体流程和提示词。流程为：生成多组互斥查询 → 检索 → 逐篇判断是否满足问题 → 从相关论文的章节里挑选引文继续扩展 → 再判断。`pasa/` 目录保留了它的 ar5iv 章节与引文解析代码和许可证，改动写在 `pasa/__init__.py`。
  - PaSa 自带的 7B 模型需要 GPU，这里改由用户配置的 OpenAI 兼容模型同时担任爬取者和判断者。判断分数取「True」的概率：模型返回 logprobs 时按概率计算，否则按输出的 True/False 记 1 或 0。
  - Google 检索换成 arXiv、PubMed、Europe PMC、OpenAlex。生物医学论文经 Europe PMC 的参考文献和被引列表扩展，arXiv 论文按 PaSa 原方式从 ar5iv 章节解析引文。OpenAlex 覆盖所有领域，并按预算批量扩展参考文献与被引论文。
- **PaperQA2**（[Future-House/paper-qa](https://github.com/Future-House/paper-qa)，Apache-2.0）：读取开放获取全文（Europe PMC JATS、arXiv 经 ar5iv），按章节分块，再用 `Docs.aget_evidence` 做检索、逐块摘要与 0–10 打分（RCS），返回证据段落。按问题覆盖不同章节，并将最多 12 段原文交给 Worker；最终回答仍由 Worker 生成，并逐条核对引用。PMCID 补全、各篇下载和模型证据提取分别处理失败；模型步骤失败时保留已读取的原文，标记为部分完成，不伪造摘要或分数。

## 接口

- `GET /healthz`
- `POST /v1/search`，请求头 `Authorization: Bearer $LITAGENT_TOKEN`。请求体见 `app/main.py` 的 `SearchRequest`，包含问题、领域、检索式、候选、年份、模型（地址、模型名、Key）和预算。返回所有论文的判断分数与理由、发现路径、证据段落和每步日志。

全文下载最多 4 路并行，沿用来源间隔并遵守 Retry-After。检索和证据阶段共用请求的总时间预算，为全文保留时间；超时保留已完成结果。非英文问题可增加一次短英文证据查询，与下载并行，以覆盖所问的参数和比较；不增加用户调用次数或频率限制。Worker 传递原文的总预算为 60 KB。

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
- 服务不保存任何数据。

## 本地联调

`dev/stub_llm.py` 是一个按关键词判断的 OpenAI 兼容桩模型，只用来验证流程是否跑通，不能用来评估检索质量：

```bash
python dev/stub_llm.py &
LITAGENT_TOKEN=... LITAGENT_ALLOW_PRIVATE_LLM=1 uvicorn app.main:app --port 8790
```
