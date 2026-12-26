# 知序 · Zhixu

> **知其理，明其序。**
> 免费开源、离线优先、真实联网核验的公务员考试 AI 综合学习 App。

- **开源许可证**：MIT（见 [LICENSE](./LICENSE)）
- **开源仓库**：https://github.com/luo173176/zhixu
- **APK 下载与发布页**：https://github.com/luo173176/zhixu/releases（也可在 App「我的 → 版本与更新 → 检查新版本」中直接检查最新 Release）

## 应用图标「三简成序」与界面截图（v1.2.0 Apple Design 版）

![知序图标对比与外观预览](docs/icon-preview-v1.2.0.png)

| 首页浅色磁悬浮贴纸 | 行测五大类工作台 | 申论一屏切换工作台 |
|---|---|---|
| ![首页浅色](docs/screenshots/02-home-light.png) | ![行测五大类](docs/screenshots/04-xingce-5cat.png) | ![申论一屏](docs/screenshots/05-shenlun-onepage.png) |

| 时政日报（真实检索生成） | 安卓真机 AI 逻辑题 | 深色模式 |
|---|---|---|
| ![时政日报](docs/screenshots/06-news-real.png) | ![安卓AI逻辑](docs/screenshots/07-android-ai-logic.png) | ![深色模式](docs/screenshots/03-home-dark.png) |
- **本地优先**：学习记录、计时报告、模板、每日缓存、错题与收藏均保存在本机 IndexedDB（Dexie），无自建后端账号、不上传服务器。
- **真实 AI 与联网**：AI 走统一 OpenAI 兼容服务层，搜索走插件化搜索服务层，模块统一经由任务调度中心协作；时政日报强制先真实联网检索、抓取核验后再交给 AI 整理。

## 一、技术栈

| 层 | 技术 |
|---|---|
| 前端框架 | React 19 + TypeScript 5.7（strict）+ Vite 6 |
| 样式与设计 | Tailwind CSS v4 + 自定义设计令牌（暖宣纸浅色 / 松烟墨深色模式，磁悬浮贴纸马赛克布局） |
| 本地数据库 | IndexedDB（Dexie 4）+ localStorage 同步计时草稿镜像 |
| 校验 | Zod（AI JSON 输出结构校验、备份文件校验） |
| 移动端打包 | Capacitor 6（已生成 `android/` 原生工程并构建出 Debug APK，已在 Android 16 真机安装运行） |
| 测试 | Vitest 3（单元 + 集成 + 真实 API 测试）、Playwright（Edge Web E2E）+ Android WebView CDP 真机测试 |

## 二、如何运行

环境要求：Node.js ≥ 20（本机实测 v22.24.0）、npm；构建安卓需 JDK 17 与 Android SDK（`compileSdk 34`）。

```bash
cd projects/zhixu
npm install

# 启动开发服务器（默认 http://127.0.0.1:5188，内置 /__cors-proxy 跨域代理中间件）
npm run dev

# 类型检查 + 生产 Web 构建（输出 dist/）
npm run build

# 运行单元与集成测试（38 项，含故障注入与搜索失败拦截）
npm run test:unit   # 或 npm test

# 运行真实 API 测试（非 Mock，调用本机网关与公网真实搜索端点，约 3 分钟）
npm run verify:apis

# 运行 Web UI Playwright E2E（使用本机 Microsoft Edge，无需下载浏览器）
npm run test:e2e
```

### 安卓 APK 构建

```bash
# 自动 build + cap sync + gradlew assembleDebug
npm run apk:debug

# 或分步执行
npx cap sync android
cd android
# Windows 本机如遇 Gradle 分发 SSL 问题，wrapper 已配置腾讯镜像；Maven 已配置阿里云镜像优先
GRADLE_USER_HOME=D:\AgentCache\gradle JAVA_HOME=D:\dev\jdk17 ./gradlew assembleDebug --no-daemon
```

产物路径：`android/app/build/outputs/apk/debug/app-debug.apk`（包名 `app.zhixu.gongkao`，应用名「知序」，自绘「知」字品牌图标）。

## 三、如何配置 AI Provider

应用内路径：**底部「我的」→「AI 渠道管理」→「新增」**（或在已有渠道上「编辑 / 测试连接」）。

1. 预置渠道（首次启动自动写入，可随时编辑或删除）：
   - **本机 Magpie 网关（OpenAI 兼容）**：`http://127.0.0.1:3425/v1`，默认模型 `workbuddy/deepseek-v4.1-flash`（备选 `group/deepseek`、`group/kimi-k3.2-flash`）。在运行 Magpie 的电脑上开箱即可真实调用，无需额外 Key。
   - **DeepSeek / OpenAI / Moonshot 官方**：已填好 Base URL 和默认模型但默认**停用**，需用户填入自己的 API Key 并启用。
2. 自定义任意 OpenAI 兼容接口：填写 `名称`、`Base URL`（支持带 `/v1` 或不带）、`API Key`、`模型列表`（逗号分隔）、`默认模型`、`优先级`、`超时`、`重试次数`。兼容 DashScope `compatible-mode`、智谱 `paas/v4`、SiliconFlow、Ollama 等。
3. 故障切换规则：
   - 连接失败、超时、HTTP 5xx → 指数退避有限重试（`maxRetries` 次）后自动切下一可用 Provider。
   - HTTP 429 限流 → 尊重 `Retry-After` 或指数退避；重试预算耗尽后切换备用 Provider。
   - Key 错误（401/403）、模型不存在（404）→ **绝不在同一渠道无限重试**，立即切换下一 Provider。
   - `response_format: json_object` 不被支持（400）→ 自动去掉该参数改为提示词约束 JSON 并立即重试。
   - JSON 解析或 Zod Schema 校验失败 → 追加纠错消息要求模型修复一次，再失败切换渠道。
4. 按模块指定模型：在 **「我的」→「模块调用配置」** 中为成语辨析、时政日报、概念寓言、逻辑训练、面试表达分别指定主 Provider、模型、备用渠道与缓存有效期。

## 四、如何配置搜索 Provider

应用内路径：**底部「我的」→「搜索渠道管理」→「添加渠道 / 配置 / 单独测试」**。

- **开箱默认启用（免 Key、已本机实测返回 200）**：
  1. **Firecrawl（`api.firecrawl.dev/v2`）**：同时提供 `/search` 搜索与 `/scrape` 网页提取。免 Key 按 IP 每日限额（超额返回 429），填入 `fc-` 开头 Key 可获免费 1,000 积分与更高限速额度。
  2. **Bing 公开 RSS 检索（`cn.bing.com/search?format=rss`）**：免 Key 公开 RSS 输出。注意这**不是**微软已退役的 Bing Web Search API；结果数与相关性受 Bing 公开页策略影响，非 CORS 环境下浏览器自动回退本地代理，安卓走原生网络栈。
- **已接入代码、需用户 API Key 的渠道**（Tavily、Exa、Linkup、You.com、Brave、SerpAPI、Serper、Jina Search、Google PSE 存量过渡、SearXNG 自定义实例）：在「添加渠道」目录中点击添加，填入 Key（或实例地址）→ 启用 → 点击「单独测试」。只有真实测试通过或官方免 Key 验证的插件才会标记「可用」，绝不把未测试接口伪装成可用。
- **明确标注不伪装可用**：
  - 微软 **Bing Web Search API** 已于 **2025-08-11** 退役，在目录中展示为「已退役不可添加」。
  - **Google Programmable Search (Custom Search JSON API)** 已对新客户关闭并计划于 **2027-01-01** 全面停服，标注为「仅限存量客户过渡」。
  - **Jina Reader** 归类为纯网页提取插件（`capabilities.search=false`），不会被当作搜索渠道调用。
- **自定义搜索 API**：支持自定义 `searchUrl`（`{{query}}` 占位）、GET/POST、`bodyTemplate`、结果数组路径（如 `data.list`）与字段映射（`titleField`、`urlField`、`snippetField`、`dateField`），以及可选的网页提取 URL 模板（`extractUrlTemplate`）。
- **CORS 与原生网络**：Tavily、Firecrawl 已实测允许 `Access-Control-Allow-Origin: *` 可直接从浏览器调用；非 CORS 接口在浏览器开发/预览下自动回退 `/__cors-proxy`（若静态部署不支持该路径，可在「模块调用配置 → 高级」配置自定义代理前缀），在安卓 APK 下统一走 Capacitor 原生网络栈（`CapacitorHttp`）绕过 CORS。

## 五、版本检查更新说明

- 入口：**「我的 → 版本与更新 → 检查新版本」**（安卓真机实测运行截图见 docs/screenshots/09-update-check.png）。
- 数据源：从 `package.json` 的 `zhixu.repoUrl`（默认 `https://github.com/luo173176/zhixu`）读取仓库。默认调用 GitHub Releases REST API（`releases/latest`，开启预发布开关时读取 `releases` 列表）；若 API 遇到限流或 `api.github.com` 域名网络/DNS 不可达，自动回退到 `github.com` 主域名的公开 `releases.atom` 订阅源（备用源无二进制直链时不猜测 APK 链接，引导打开 Release 页面下载）。按语义版本（semver，支持 `v` 前缀与 Beta/RC 预发布排序）与当前 `package.json.version` 比较。
- 行为：
  - 启动时默认**每天最多一次静默检查**最新正式版（24 小时缓存），不弹窗打扰；若发现新版本，底部「我的」标签显示红点提示。
  - 手动点击立即联网检查，展示最新版本号、发布时间与更新日志；若有新版可点击「浏览器下载 APK」（打开外部浏览器下载 Release 中的 `.apk` 附件，不会自动替换安装）或查看 Release 页面。
  - 遇到 GitHub API 限流（403/429）、网络超时或无 Release（404）时明确显示原因，并提供「直接打开发布页」按钮，绝不伪造版本信息。
  - 支持在卡片「检查更新设置」中自定义 GitHub 仓库地址（适合 fork 后跟踪自己的仓库）。

## 六、六大模块与数据说明

| 模块 | AI | 搜索 | 强制联网 | 核心实现 |
|---|---|---|---|---|
| 训练计时 | 否 | 否 | 否 | 行测默认五大类（可自定义增删）、申论一屏紧凑逐题计时、自由正/倒计时；单调时钟 + 心跳持久化 + 中断只恢复可验证时间；报告与统计共用 `timerSessions` 表 |
| 成语辨析 | 是 | 按需 | 否 | 易混词 8 要素卡片、四选一快练、错题自动收录、按词/日期/难度历史查询、联网核查状态由系统按真实检索结果写入 |
| 时政日报 | 是 | 是 | **是** | 检索→核验链接标题/发布时间/剔除栏目页与旧闻→去重与交叉印证→资料传入 AI→`sourceRefIds` 质检→URL 强制取自检索结果；区分客观事实与 AI 解读；刷新保留历史版本 |
| 概念寓言 | 是 | 按需 | 否 | 10 大领域 36 个概念库轮换 + 用户指定概念定制（可联网核查定义），原创故事与概念映射表 |
| 逻辑训练 | 是 | 按需 | 否 | 12 类题型轮换，选项键校验 + 独立 AI 二次解题自检（不一致自动换题重命 1 次，仍不一致显式标注），错题本 |
| 面试表达 | 是 | 按需 | 否 | 六大题型教学、10 段完整教学结构、政策链接仅保留真实检索 URL、本地「我的开口提纲」保存，不用空洞 AI 打分 |

## 七、已完成的测试与真实验证摘要（v1.1.0）

- **Vitest 单元与集成测试**：**59 项全部通过**（计时可靠性、AI 服务错误码/超时/流式/JSON/故障切换/日志脱敏、搜索插件解析/429 Retry-After/熔断/质量不足切换、任务调度端到端与搜索失败拦截、备份剥离 Key 与恢复、审查回归 7 项、检查更新 6 项，以及 Apple HIG 视觉可访问性守护 3 项）。
- **Apple Design 改版（v1.2.0）**：按 HIG 全面重做语义色板（文字对比度全部 ≥4.5:1）、`rem` 字号阶梯（最小 ≥11px，正文 15–17px）、44px 图标触控区、悬浮玻璃胶囊 Tab Bar 与 Sheet 弹窗，重绘「三简成序」矢量应用图标；设计审查文档见 [docs/10-Apple设计审查与改版方案.md](docs/10-Apple设计审查与改版方案.md)。
- **真实 API 测试（非 Mock）**：首轮 9/9 通过（本机 Magpie 非流式/流式/逻辑题自检、免 Key Firecrawl 搜索与提取、Bing RSS、Tavily/Exa/Linkup/SerpAPI 无效 Key 真实 401/403、Tavily 无效 Key 编排器自动切 Firecrawl 备用返回真实结果、时政日报端到端真实检索+AI 生成并保存引用）。
- **Playwright Web E2E**：**7 组全通过**（首次启动弹窗与真实仓库地址/贴纸排序隐藏持久化/深色模式、行测默认五大类与计时快捷开始、申论一屏无需滚动且多次进入片段完整与中断恢复、六模块跳转/渠道增删/退役标注/备份下载恢复、检查新版本检测与红点与下载确认与限流降级）。
- **代码审查修复（v1.1.0）**：完成全量双轴审查（报告见 [docs/09-代码审查报告.md](docs/09-代码审查报告.md)），P0（同模块并发覆盖/事务）与全部 P1、高价值 P2 已修复并附回归测试；新增检查更新功能与 GitHub Releases 发版闭环。
- **Android 真机实测**：在已连接的 **Redmi 23078RKD5C（Android 16）** 真机上通过 `adb install` 安装 Debug APK，COLD 启动成功、无 FATAL 异常；通过 CDP（Chrome DevTools Protocol）连接 WebView 实测：快捷开始行测计时实时走动、切题型正常、安卓物理返回键正确返回应用内上一页、真机调用 Magpie AI（开发机 `adb reverse tcp:3425`）真实生成逻辑题并通过自检。真机报告见 `docs/android-device-test.json`。

## 八、可选的用户配置说明

1. **云端 AI 与搜索 API Key（可选）**：电脑端若运行 Magpie 网关，AI 模块无需 Key 即可使用；时政搜索默认免 Key（Firecrawl 免 Key + Bing RSS）。若脱离本机 Magpie 环境或手机独立使用（手机 `127.0.0.1` 指手机自身），请在 App「AI 渠道管理」中配置你自己的 DeepSeek/OpenAI/其他兼容接口 API Key（开发者安卓调试时可使用 `adb reverse tcp:3425 tcp:3425` 转发本机网关）。
2. **第三方服务条款**：免费开源不代表第三方 API 永久免费，请自行查阅服务商额度、计费与使用条款。

更多细节请阅读 `docs/` 下的架构设计、数据库结构、AI API 配置、搜索 Provider 接入、模块说明、测试报告、验收报告与已知问题清单。
