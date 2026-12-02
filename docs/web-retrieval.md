# Web retrieval in KnowHow dialogue
Ordinary dialogue can route a public fact check or release lookup to
`search_web` instead of `search_publications`. No additional confirmation
or toolbar control is inserted. Clearly offline and literature-only requests
remain scoped. Only short public search terms go to the search services.
Stored web citations show source type and actual returned text, separately
from bibliographic records. A missing result cannot establish a claim.
By default, lookups cover public news, project/reference indexes and selected
primary websites. Set an authorized **BRAVE_SEARCH_API_KEY** Site secret
for wider web-index coverage. Do not commit the secret. The Riemann smoke
test independently retrieves the live Clay and Lean pages; their current
contents determine the displayed evidence, not a stored status.

明确请求论文时，即使用户说「联网」，仍走学术索引；明确找官网、发布页或 GitHub 仓库时走网页检索。公开 GitHub 仓库的完整链接或 `owner/repo` 可优先查官方仓库记录，不打开任意网页。无通用搜索 API 配置时，覆盖仍限于公共索引和已有的权威来源。

公开网页核实被选为必需时，如果模型未提交可用的网页工具请求，后端会用合规的当前问题补查一次，不发送历史对话或附件。网页来源不可用时，仅在有帮助时提供稳定背景，明确当前事实未核实；文献和附件的证据要求不变。
