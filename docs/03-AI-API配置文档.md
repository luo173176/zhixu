# 知序 · AI API 配置与兼容性文档

## 1. 统一接口规范

AI 服务层仅对接 **OpenAI Chat Completions 兼容接口**（`POST {baseUrl}/chat/completions`）。`buildChatUrl` 自动兼容 `baseUrl` 以 `/v1` 结尾或直接以 `/chat/completions` 结尾的情况。

请求头：`Content-Type: application/json`；若配置了 `apiKey` 则附加 `Authorization: Bearer <key>`，并支持 `extraHeaders` 自定义头（用于部分需要额外租户/组织头的服务）。

## 2. 模型能力声明（ModelCapability）

每个模型对象包含：`id, contextWindow, maxOutputTokens, supportsJson, supportsStream, supportsTools, supportsVision`。系统根据这些声明决定：

- `supportsStream=false` 时即使页面开启流式展示也退回非流式请求；
- `supportsJson=false` 或降级移除 `response_format` 时，自动注入严格 JSON 系统提示词；
- 模型名匹配 `o1/o3/reasoner` 时默认省略 `temperature`，避免推理模型报参数错误。

## 3. 不同服务商兼容性核验与自适应策略

任务书要求「不要仅凭接口名称相似就认定完全兼容」，因此 `AIService` 在统一抽象之上实现了**运行时参数自适应降级**：

| 差异点 | 处理策略 |
|---|---|
| 部分服务拒绝 `response_format`（400 `Unsupported parameter: response_format`） | 捕获 400 且报错含 `response_format` → 设置 `omitJsonFormat=true` 并自动重试（不消耗传输重试次数），同时强化提示词 JSON 约束 |
| 部分服务不支持 `temperature`（推理模型） | 400 含 `temperature` 或命中推理模型命名 → 省略 `temperature` 重试 |
| 部分服务不支持流式 `stream_options.include_usage` | 400 含 `stream_options` → 移除该字段重试；若 API 未返回 usage，则估算 token 并在日志/统计中标记 `usageEstimated: true`（不冒充精确值） |
| 模型输出带 Markdown 代码围栏或额外文字 | `extractJsonFromText` 依次尝试代码围栏提取、括号平衡扫描、纯 JSON.parse，然后过 Zod Schema |
| 返回字段缺失或类型偏差 | 首次 schema 失败触发一次「纠错修复对话」（不占用网络重试预算，即使 `maxRetries=0` 也会执行修复）；仍失败则判定 `bad_format` 切换下一 Provider |
| 推理模型返回 `reasoning_content` | 只读取 `message.content` 作为最终回答，不把思维链混入 JSON 解析 |

## 4. 错误分类与切换矩阵

| 情况 | 判定 kind | 同渠道重试？ | 跨渠道切换？ |
|---|---|---|---|
| HTTP 401 / 403 | `auth` | 否（绝不空转重试） | 立即切换 |
| HTTP 404 / `model_not_found` | `model_not_found` | 否 | 立即切换 |
| HTTP 429 | `rate_limit` | 按 `Retry-After`（封顶 20s）或指数退避，在 `maxRetries` 内 | 耗尽后切换 |
| HTTP 5xx | `server` | 指数退避（0.8s → 1.6s → …封顶 8s + 抖动） | 耗尽后切换 |
| 超时（AbortController）/ `HttpTimeoutError` | `timeout` | 在 `maxRetries` 内重试 | 耗尽后切换 |
| 网络连接错误（TypeError / fetch failed） | `network` | 有限重试 | 耗尽后切换 |
| JSON / Schema 不合格 | `bad_format` | 先做 1 次 JSON 纠错对话 | 再失败立即切换 |
| 用户主动取消（AbortSignal） | `aborted` | 否，立即停止所有重试与切换 | 抛 `任务已被用户取消` |

## 5. 本机 Magpie 预置网关

- 地址：`http://127.0.0.1:3425/v1`，模型 `workbuddy/deepseek-v4.1-flash`（默认，响应快）、`group/deepseek`、`group/kimi-k3.2-flash`。
- 实测（详见测试报告）：非流式请求 2.0–2.9s 返回真实 token `usage`；流式 SSE 返回 26–30 个增量 chunk；逻辑题结构化生成 + 独立自检真实通过。
- **安卓注意**：手机上的 `127.0.0.1` 指向手机自身。本机开发调测可使用 `adb reverse tcp:3425 tcp:3425` 将手机环回端口映射到电脑 Magpie（已在真机实测可用）；脱离 ADB 日常使用请在手机端配置自己的云端 API Key。

## 6. 密钥安全与日志脱敏

- 不在代码中硬编码开发者个人云端 Key；`aiProviders` 的 Key 仅保存在本机 IndexedDB。
- `transport.redactSecrets` 统一对错误信息、响应片段中的 Bearer Token、`sk-*`、`tvly-*`、`fc-*` URL 参数 `api_key` 和 JSON 中的 `apiKey` 字段做 `***REDACTED***` 替换；AI/搜索日志写入前二次脱敏。单元测试已验证包含密钥的错误响应入库后不含明文 Key。
