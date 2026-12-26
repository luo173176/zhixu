<div align="center">
  <img src="public/icon.svg" width="88" alt="知序图标「三简成序」" />
  <h1>知序 · Zhixu</h1>
  <p><strong>知其理，明其序。</strong><br/>免费开源、本地优先、真实联网核验的公务员考试 AI 学习 App</p>
  <p>
    <a href="https://github.com/luo173176/zhixu/releases/latest"><img src="https://img.shields.io/github/v/release/luo173176/zhixu?label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC" alt="最新版本" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-1554C0" alt="MIT License" /></a>
  </p>
  <p>
    <a href="https://github.com/luo173176/zhixu/releases/latest">下载安卓 APK</a> ·
    <a href="./RELEASE_NOTES.md">更新日志</a> ·
    <a href="https://github.com/luo173176/zhixu">GitHub 仓库</a>
  </p>
</div>

| 首页磁悬浮贴纸 | 申论自定义模板与时间 | 概念寓言：先故事后概念 |
|---|---|---|
| ![首页](docs/screenshots/02-home-light.png) | ![申论模板](docs/screenshots/10-shenlun-setup.png) | ![概念寓言](docs/screenshots/17-fable-story-first.png) |

## 功能亮点

- **训练计时（纯本地）**：行测五大类分项计时、申论一屏逐题切换（支持任意考试分钟数与题数、三/四/五题一键模板）、自由正/倒计时；单调时钟 + 中断恢复，报告与统计共用同一份数据。
- **AI 学习五模块**：成语辨析、逻辑训练（独立 AI 二次解题自检与错题重练）、概念寓言（先读故事再揭晓概念）、面试表达（六大题型教学）、时政日报（**强制真实联网检索核验**，绝不凭模型记忆编造新闻）。
- **顺手的历史浏览**：各模块统一「历史」入口，支持关键词搜索、点选原地查看完整正文、上一篇/下一篇连续翻阅，不改动默认缓存。
- **本地与隐私优先**：学习记录、计时报告、错题、收藏与模板全部保存在本机 IndexedDB；无账号、不上传服务器；备份导出默认剥离 API Key，支持覆盖/合并恢复。
- **Apple Design 视觉与更新**：遵循 Apple HIG 的语义色板（文字对比度实测均 ≥4.5:1）、深浅色模式、悬浮玻璃导航与中文确认弹窗；内置「检查新版本」（GitHub Releases，支持应用内检查与浏览器下载 APK）。

## 使用说明（AI Key 与搜索）

- **安卓安装**：从 [Releases](https://github.com/luo173176/zhixu/releases/latest) 下载 `.apk` 覆盖安装（包名 `app.zhixu.gongkao`）。
- **AI 渠道**：所有 AI 模块走 OpenAI 兼容接口，在「我的 → AI 渠道管理」填入自己的 API Key（如 DeepSeek 官方）即可使用；支持多 Provider 优先级与自动故障切换。电脑端也可配置本机 OpenAI 兼容网关地址。
- **搜索渠道**：默认带免 Key 搜索（Firecrawl 免 Key 额度 + Bing 公开 RSS），也可在「搜索渠道管理」添加 Tavily 等渠道；微软旧版 Bing Web Search API 已退役并明确标注不可用。
- 免费开源不代表第三方 API 免费，请自行查阅各服务商的额度与计费条款。

## 本地开发与构建

技术栈：React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · Dexie（IndexedDB）· Zod · Capacitor 6。

环境：Node.js ≥ 20；打包安卓需 JDK 17 与 Android SDK（`compileSdk 34`）。

```bash
git clone https://github.com/luo173176/zhixu.git
cd zhixu
npm install

npm run dev        # Web 开发服务 http://127.0.0.1:5188（内置 /__cors-proxy 跨域代理）
npm run build      # 类型检查 + Web 生产构建
npm run test:unit  # Vitest 单元与集成测试（59 项）
npm run test:e2e   # Playwright E2E（本机 Edge，7 组）
npm run apk:debug  # 构建并打包 Debug APK（Windows，输出于 android/app/build/outputs/apk/debug/）
```

## 文档与许可

- 详细文档见 [`docs/`](docs)： [模块功能说明](docs/05-模块功能说明.md) · [AI 配置](docs/03-AI-API配置文档.md) · [搜索接入](docs/04-搜索Provider接入文档.md)
- 设计与审查：[Apple HIG 设计审查](docs/10-Apple设计审查与改版方案.md) · [代码审查报告](docs/09-代码审查报告.md)
- 许可：[MIT License](./LICENSE)
