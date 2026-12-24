# 参与贡献（Contributing）

感谢关注「知序」！本项目采用 MIT 许可证开源。

## 本地开发

1. `npm install`
2. `npm run dev` 启动本地开发服务器
3. 提交前请确保：
   - `npx tsc --noEmit -p tsconfig.json` 通过
   - `npx vitest run` 全部通过（如需验证真实外部 API 行为，可另运行 `npm run verify:apis`）
   - `npm run build` 通过

## 原则

- 不将任何真实 API Key 硬编码或提交进仓库；日志与备份必须遵守密钥脱敏规则。
- 时政日报等实时事实内容必须经统一搜索与调度中心联网检索核验，禁止用模型记忆冒充实时信息。
- 新增搜索渠道时实现 `SearchPlugin` 插件接口，分别声明 `capabilities.search` 与 `capabilities.extract`，并如实填写价格/额度说明与 `status` 标记；已退役 API 不得伪装为可用。
- 计时与统计逻辑改动需同步补充 `tests/unit/timer.test.ts` 测试用例。
