# 知序 · 搜索 Provider 接入与调研文档

调研与实测日期：**2026-12-24**。所有定价/免费额度信息均来自官方文档或官网定价页核查；网络可达性与 HTTP 状态码为本机实测结果。

## 1. 能力分离建模

`SearchPlugin` 接口强制分离两类能力：

- `capabilities.search`：关键词搜索，返回统一结构 `UnifiedSearchResult { title, url, domain, snippet, publishedAt?, contentType, providerId, pluginId, providerName, providerKind, retrievedAt, rawRef?, extractedText? }`。
- `capabilities.extract`：网页正文提取，输入 URL，返回 `ExtractedPage { url, title?, content, publishedAt?, providerId, pluginId, retrievedAt }`。
- `SearchService.getProviderOrder` 会过滤掉不具备对应 `capabilities` 标志的渠道（例如 Brave、Bing RSS 没有提取能力，永远不会被用来提取正文；Jina Reader 没有搜索能力，永远不会被当作搜索渠道）。

## 2. 插件逐项状态与调研表

| 插件 ID | 类型 | 搜索 | 提取 | 鉴权与免费额度（官方核查） | 端点 | 本机实测状态 |
|---|---|---|---|---|---|---|
| `firecrawl` | AI 搜索 | 是 | 是 | 免 Key 可用（按 IP 每日限制请求数与积分，超额 429）；注册免费 Key 赠 1,000 积分并提高限额 | `POST /v2/search`、`POST /v2/scrape` | **已实测无 Key 200**（搜索+提取均真实返回），CORS `*`；标记 `keyless-verified` |
| `bing-rss` | 通用网页 | 是 | 否 | 免 Key 公开 RSS 输出（非官方付费 API） | `GET https://cn.bing.com/search?format=rss&q=...` | **已实测 200 RSS**；解析中文本地化 `pubDate`（`23 12月 2026`）并剥离复杂 `site:` 操作符避免空结果；标记 `keyless-verified` |
| `tavily` | AI 搜索 | 是 | 是 | 官网 pricing 核实：**每月 1,000 免费 credits，无需信用卡**，每月 1 日重置 | `POST https://api.tavily.com/search`、`/extract` | 端点连通、CORS `*`，无效 Key 实测 **HTTP 401**；本机无真实付费 Key，数据检索需用户填 Key |
| `exa` | AI 搜索 | 是 | 是 | 官方 pricing.md 核实：Starter **每月 $10 免费额度（约 2,500 次 Lite 搜索）**，每月 1 日重置 | `POST https://api.exa.ai/search`（头 `x-api-key` 或 Bearer）、`/contents` | 端点连通，无效 Key 实测 **HTTP 401 Invalid API key** |
| `linkup` | AI 搜索 | 是 | 是 | 官方定价页按成功请求扣费，具体赠送额度以账户后台为准（未虚构固定额度） | `POST https://api.linkup.so/v1/search`（`q`, `depth`, `outputType:'searchResults'`）、`/v1/fetch` | 官方文档核对请求/响应格式；无 Key 实测 **HTTP 401 Unauthorized** |
| `youcom` | AI 搜索 | 是 | 否（网页抽取不作为独立 extract） | 需开发者 Key，官方提及有免费测试额度，具体以后台为准 | `POST https://ydc-index.io/v1/search`（头 `X-API-Key`） | 官方 cURL 确认 **POST `/v1/search`**（旧 `GET /v1/search` 官方已停止新功能开发）；本机探测边缘节点返回 403 拦截 |
| `brave` | 通用网页 | 是 | 否 | 已取消永久免费档，需绑卡，按用量计费（常见每月 $5 抵扣额度，以官网结算页为准） | `GET https://api.search.brave.com/res/v1/web/search`（头 `X-Subscription-Token`） | 代码按官方文档接入；本机网络访问 `api.search.brave.com` **超时**（如实标注，可在网络可达环境使用） |
| `serpapi` | 通用网页 | 是 | 否 | 付费 API，开发者免费月度额度以官网 pricing 为准；注意无 Key 且 `q=test` 返回的是公开缓存演示页而非真实权限 | `GET https://serpapi.com/search.json`（`engine`, `q`, `api_key`） | 真实无效 `api_key` 实测 **HTTP 401 Invalid API key** |
| `serper` | 通用网页 | 是 | 否 | 按积分计费，注册赠送一次性免费积分以官网为准 | `POST https://google.serper.dev/search`（头 `X-API-KEY`） | 无效 Key 实测 **HTTP 403 Unauthorized** |
| `searxng` | 聚合/自建 | 是 | 否 | 开源免费（AGPL），自托管；公共实例可能限制 `format=json` | `{baseUrl}/search?q=...&format=json` | 标准 JSON 协议接入，需用户填自建实例地址；本机测试公共实例 `searx.be` 超时 |
| `jina-search` | AI 搜索 | 是 | 否 | 需要 Jina API Key | `GET https://s.jina.ai/{query}`（Bearer） | 按官方格式实现；本机网络探测 `s.jina.ai` 超时 |
| `jina-reader` | **纯网页提取** | 否 | 是 | 无 Key 有限速，API Key 提升限额 | `GET https://r.jina.ai/{url}`（`X-Return-Format: markdown`） | **纯提取插件**，不参与关键词搜索；本机网络探测 `r.jina.ai` 超时 |
| `custom` | 自定义 API | 是 | 可选 | 取决于用户对接的接口 | 用户自定义 URL/方法/请求头/路径映射 | 用户配置并点击「单独测试」后判定可用性 |
| `google-pse` | 通用网页（过渡） | 是 | 否 | 原 100 次/日免费仅限存量；**已停止新客户开通，计划 2027-01-01 停服** | `GET https://www.googleapis.com/customsearch/v1` | 标记 `deprecated`，仅供存量用户过渡期使用 |

## 3. 已退役 API（明确不伪装为可用）

- **微软 Bing Web Search API（Azure）**：官方 Microsoft Lifecycle 公告于 **2025-08-11 停用**。知序**没有**为其编写假接入代码，而是在「添加渠道」目录中展示「已退役 · 不可添加」卡片（附退役日期与微软官方说明），并提供免 Key 的「Bing 公开 RSS 检索」作为不同的公开数据源替代。
- 参考链接：`https://learn.microsoft.com/lifecycle/announcements/bing-search-api-retirement`、`https://docs.exa.ai/docs/admin/pricing.md`、`https://www.tavily.com/pricing`、`https://docs.firecrawl.dev/rate-limits.md`、`https://documentation.you.com/api-reference/search`。

## 4. 故障切换、熔断与健康检查机制

`SearchService`（`src/services/search/searchService.ts`）实现：

1. **触发切换的场景**：连接失败/网络错误、超时、HTTP 5xx、HTTP 429、Key 失效（401/403/未填 Key）、返回空结果、返回格式异常（非 JSON/缺数组/HTTP 200 错误负载）、搜索质量不足。
2. **429 与 Retry-After**：解析响应头 `Retry-After`。若存在，写入 `circuitOpenUntil = now + clamp(retryAfter, 5s, 120s)` 冷却该渠道，并**立即切换下一渠道**，绝不继续猛刷被限流接口。
3. **有限重试**：瞬时错误（超时/5xx/网络）在同一渠道最多额外重试 1 次（短退避 + 抖动）；401/403/400/429/格式异常不在同渠道内重试。
4. **熔断器**：连续失败 ≥ 3 次打开熔断 90 秒（`healthStatus='open'`）；鉴权错误进入 10 分钟冷却；未填 Key 进入短冷却并标记 `unhealthy`（便于用户补 Key 后快速恢复）。冷却期间跳过该渠道；**若所有候选都处于冷却期**，挑选最早到期者进行半开探测以保证系统能自愈。
5. **搜索质量评分**：检查有效标题/URL/摘要占比（≥50%）；若指定 `domainFilter`，检查目标域名命中率（≥25%）；否则按查询中文 2-gram 与英文关键词命中比例评估相关性（<20% 判为质量不足）→ 先用精简换词查询重试一次，仍不足则切换下一搜索渠道。低质量降级通过时报告 `partial: true` 并附原因。
6. **额度展示**：仅当 HTTP 响应头存在 `x-ratelimit-remaining-requests` / `x-ratelimit-remaining` 等额度字段时记录到 `lastQuotaInfo`，否则界面明确显示「该服务商未提供剩余额度接口」而非编造数字。

## 5. 自定义搜索 API 示例

- `searchUrl`：`https://my-api.example.com/search`（支持 `{{query}}`）
- `method`：`POST`
- `bodyTemplate`：`{"query":{{queryJson}},"limit":{{limit}}}`（`{{queryJson}}` 自动转义为合法 JSON 字符串）
- `resultsPath`：`data.items`
- `titleField` / `urlField` / `snippetField` / `dateField`：`title` / `link` / `summary` / `publish_time`
- `headersJson`：`{"Authorization":"Bearer {{apiKey}}"}`
- 如需同时作为网页提取渠道：填写 `extractUrlTemplate`（如 `https://my-api.example.com/fetch?u={{url}}`）。
