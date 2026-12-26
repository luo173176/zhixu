# 知序 v1.2.0 · Apple Design 审查与改版方案（Design review）

> 审查依据：本次直接核对了 Apple 官方开发者网站实时页面（`app-icons`、`typography`、`tab-bars`、`color`、`buttons`、`accessibility`、`dark-mode`，其中后四者读取官方 `.md` 全文）以及技能本地 `tokens.md`、`cross-platform.md`、`liquid-glass.md`、`web-build.md`（共 11 份）。凡引用自 HIG 的数字/句子均来自上述已读文本；自选的间距、圆角与配色组合标注为「自选令牌（skill 建议）」。知序是 React 19 + Tailwind v4 + Capacitor 的跨平台移动 Web 应用（同时打包安卓 APK 与 Web），按 `cross-platform.md` 翻译 Apple 术语：Tab bar = 底部导航 `nav`、Toolbar = `PageHeader`、System colors = CSS 语义变量、Dynamic Type = `rem` 与系统字号缩放、VoiceOver = `aria-label` 与屏幕阅读器。

### Summary

整体评级（改版前）：**Needs work**。设计本意是「公考知识的有序书桌与公文纸感」，首页不规则贴纸网格有辨识度；但当前落到了生成式界面最常见的「暖奶油底 + 高反差衬线 + 陶土点缀」默认模板配色（技能 Craft 审查 Lens 3），品牌绿同时用于非交互标题和可交互按钮，且存在多处可测量的 WCAG 对比度与触控区不达标。改版保留用户明确要求的「磁悬浮贴纸首页」「六大四字模块」和「手动浅深色切换」，把品牌记忆点收束为**「序蓝公文印」——秩序感的墨蓝主色只给交互与状态，清晰单色调功能玻璃层承载导航，内容卡以纸白与结构留白取胜**。

---

### Critical（可访问性硬伤，必须修）

1. **小字与弱化文字对比度低于 4.5:1**
   - **What（实测数值）**：浅色 `--ink-muted #8b938e` 在白卡 `#FFFFFF` 上 **3.15:1**、在页面底 `#f6f4ef` 上 **2.87:1**、在软底 `#faf9f6` 上 **2.99:1**；浅色朱砂 `--cinnabar` on `--cinnabar-soft` **3.99:1**；赭金 `--gold` on `--gold-soft` **3.27:1**；深色 `--ink-muted #839088` on `--surface-soft` **4.33:1**（均用 WCAG 相对亮度公式计算）。
   - **Why**：`accessibility › Vision` 规定 17pt 以下文字最小对比度为 **4.5:1**（官方表：Up to 17 pts | All | 4.5:1）；`dark-mode › Dark Mode colors` 进一步建议小字力争 **7:1**。
   - **Fix**：更换语义色令牌并逐对实测。新浅色 `--ink-muted #5B6472` 在白/页底/软底分别达到 **5.98 / 5.36 / 5.54:1**，深色 `#9CA7B6` 在白/软底达到 **6.84 / 5.82:1**；状态色文字 `--cinnabar` 改 `#B3261E`（浅底 **5.63:1**）/ 深色 `#FF9B91`（深底 **7.17:1**），`--gold` 改 `#7A4D00` / `#FFD27A`（**6.59 / 9.20:1**）。同时为 `prefers-contrast: more` 提供更高对比度变体（`color › Best practices`：为每种外观提供 increased contrast 变体）。
2. **大量 10px 文字低于 11pt 最低字号**
   - **What**：贴纸副标题、计时片段标签、来源元信息等使用 `text-[10px]`（10px）与 `text-[11px]`，正文多处 `text-xs`（12px）用于长段教学与新闻正文。
   - **Why**：`typography › Ensuring legibility` / `accessibility › Vision`（官方表：iOS, iPadOS 默认 17 pt、最小 **11 pt**），且 `cross-platform.md › Tokens` 要求 CSS 用 **`rem`** 以响应文字缩放。
   - **Fix**：全部 `text-[10px]` 提升至至少 `11px`（主要元信息用 12px `Caption 1`），长文阅读（时政正文、寓言故事、逻辑题干、面试示范）提升至 **15–17px（Subhead 15 / Body 17）**，并在 CSS 建立以 `rem` 定义的 HIG 文字阶梯（Large Title 2.125rem 到 Caption 2 0.6875rem）。
3. **图标按钮触控区小于 44×44**
   - **What**：首页贴纸右下角的刷新/收藏悬浮球实测约 **28–30px**，关闭弹窗与返回按钮部分 `p-1` 仅 **26–30px**。
   - **Why**：`buttons › Best practices`："a button needs a hit region of at least 44x44 pt"（`tokens.md` 与 `accessibility › Mobility` 同值）。
   - **Fix**：图标按钮统一 `.icon-btn`（44×44px），带图标+短文字标签的主按钮最小高度 44px（紧凑型计时行内按钮 ≥36px 且间距分离，作为一屏布局的明确折中，符合 `accessibility` 最小 28pt 下限）；将悬浮球从右下角移到贴纸底部带文字的操作行，消除内容遮挡。

---

### Improvements（应该修）

1. **[High] 同一品牌色表达「非交互装饰」与「可交互动作」两种含义（Color 原则）**
   - **What**：松绿 `--accent` 既涂在所有不可点击的标题、图标底托、说明标签上，又涂在「生成」「去查看」等按钮和链接上。
   - **Why**：`color › Best practices`："if you use your brand color to indicate that a borderless button is interactive, using the same or similar color to stylize noninteractive text is confusing."
   - **Fix**：新品牌墨蓝 `--accent-text`（浅 `#154CB5` / 深 `#8DB4FF`，实测 **7.68 / 8.03:1**）与填充 `--accent-fill`（浅 `#1554C0` / 深 `#2A62D6`，白字 **6.86 / 5.50:1**）**只给按钮、链接、选中态与关键状态**；非交互标题与图标统一使用墨色 `--ink` / `--ink-secondary` 或中性灰底托。同时移除卡片左侧彩色竖条等装饰附件（Craft「Remove one accessory」）。
2. **[High] 弃用模板感「暖奶油+多色马卡龙渐变+斜转文字」，重立「墨蓝与白纸」的秩序感**
   - **What**：6 张贴纸用了 6 种不同色相的粉彩渐变底，且 `rotate(-0.8deg)` 让汉字在非整数像素下渲染发虚。
   - **Why**：技能 Craft 审查 Lens 3（模板配色警示）；`typography › Conveying hierarchy`（字号、字重与颜色建立层级而非装饰）；`typography › Ensuring legibility`（清晰易读）。
   - **Fix**：改用苹果分组底 `#F2F2F7`（`tokens.md` 记录的系统灰 6 值）+ 纯白内容卡 `#FFFFFF`，深色用基础/抬升双层级 `#0E1117` / `#1A1E27`（`dark-mode › Platform considerations` 的 base 与 elevated 原则）。贴纸**取消文字旋转**，改用 5/7/12 非对称跨度、纵向错位与柔和悬浮阴影保留「磁悬浮贴纸」感，文字锐利清晰。
3. **[High] 底部导航是实色静态条，且选中态只靠颜色与 0.4px 线宽差**
   - **What**：底栏为 `bg-surface` 实色加顶边框；选中项只有颜色和 `strokeWidth` 微差。
   - **Why**：`tab-bars › iOS`：底栏悬浮于内容之上（Liquid Glass 功能层）；`accessibility › Vision`："Convey information with more than color alone." `liquid-glass.md`：Liquid Glass 只用于浮在内容上方的功能层（Tab bar、Toolbar、Sheet），不能用于内容卡片。
   - **Fix**：将底部导航改为**悬浮圆角玻璃胶囊层**（`.glass-bar`：`blur(24px) saturate(1.4)` + 半透明底 + 细描边），内容层卡片一律保持不透明；选中 Tab 增加**浅墨蓝胶囊底托（形状）+ 加粗字重（字重）+ 墨蓝色（颜色）**三重信号；`PageHeader` 与底部弹窗复用同一功能层玻璃材质，并响应 `prefers-reduced-transparency` 回退不透明（`liquid-glass.md` Review checklist #5）。
4. **[Medium] 触控目标反馈、Sheet 抓手与焦点态统一**
   - **What**：自定义按钮已有按压态但弹窗无抓手/入场过渡；桌面键盘焦点只有细边框变色。
   - **Why**：`buttons › Best practices`："Always include a press state for a custom button"；`tokens.md` 动效建议 `0.3–0.4s cubic-bezier(0.32,0.72,0,1)`（Skill suggestion）。
   - **Fix**：Modal 增加顶部抓手条、底部抽屉式圆角（小屏）与 0.32s `cubic-bezier(0.32,0.72,0,1)` 过渡；全站 `:focus-visible` 2.5px 墨蓝焦点环；新增 `prefers-reduced-motion` 关闭所有动效。

---

### App Icon 专项审查（对照已读官方 `app-icons` 原文）

- **现状问题**：
  1. `app-icons › Icon shape`：要求 "Provide square layers so the system can apply rounded corners"（预圆角会影响高光与边缘）。旧 `ic_launcher.png` 自带 `rx=112` 圆角透明边。
  2. 自适应图标前景层画了一个实心圆角方底，而 `values/ic_launcher_background.xml` 却是白色 `#FFFFFF` —— 双层背景，违背了分层图标「背景全出血不透明、前景透明图层」的原则（`app-icons › Layer design`）。
  3. `app-icons › Design`："Include text only when it's essential... Text in icons... is often too small to read easily"，且旧宋体「知」字笔画偏细、右下角小圆点细节在 48px 下糊成一团（`app-icons › Design`：avoid extremely thin line weights，minimal number of shapes）。
  4. `app-icons › Visual effects`："Let the system handle blurring and other visual effects" —— 不应在前景层烘入阴影、内边框高光等效果。
- **新图标概念「三简成序」（自选概念，符合 HIG 原则）**：
  - **隐喻**：三枚长短有序的「简/书册」立起（知识被梳理成秩序）+ 一枚温润琥珀色书签跨叠在前方，直接表达「知序 · 知其理，明其序」，**不用任何文字**。
  - **HIG 对应**：`app-icons › Design`："Consider basing your icon design around filled, overlapping shapes"（采用两个实心叠放层次：后层浅冰蓝三简、前层琥珀书签，扁平干净矢量边缘 `app-icons › Layer design` Prefer clearly defined edges）；中心放置于画布安全区（约 60% 核心区），四周留白充分，小尺寸（48px）仍清晰。
  - **图层交付**：背景层为全出血实色「序蓝」`#1554C0`（写入 `ic_launcher_background.xml`，同时用于单色自适应背景），前景层为**纯透明底**的三简+书签矢量 PNG（`ic_launcher_foreground.png`）；方形位图（`ic_launcher.png`）全出血正方形交系统裁切，圆形位图（`ic_launcher_round.png`）仅圆形裁切背景。另提供浅色/深色/单色（mono）外观预览图验证一致性（`app-icons › Appearances`：不同外观保持核心视觉特征一致）。

---

### 改版后令牌系统（全部经 WCAG 脚本实测）

| 令牌角色 | 浅色（Light） | 浅色对比度实测 | 深色（Dark） | 深色对比度实测 | 来源类别 |
|---|---|---|---|---|---|
| 分组背景 `--bg` / 卡片 `--surface` | `#F2F2F7` / `#FFFFFF` | — | `#0E1117` / `#1A1E27` | — | 背景取自 `tokens.md`（Apple text 系统灰 6 值与 base/elevated 原则），深色底为自选 |
| 墨色 `--ink` | `#14181F` | 17.79:1（on surface） | `#F3F5F9` | 15.28:1 | 自选（实测 ≥15:1） |
| 次级文字 `--ink-secondary` | `#4A5260` | 7.87:1 / 7.06:1（bg） | `#C5CEDA` | 10.50:1 | 自选（实测 >7:1） |
| 注释文字 `--ink-muted` | `#5B6472` | 5.98:1 / 5.36:1（bg） | `#9CA7B6` | 6.84:1 / 5.82:1（soft） | 自选（实测 ≥4.5:1） |
| 品牌墨蓝文字 `--accent-text` | `#154CB5` | 7.68:1 / 6.65:1（accentSoft） | `#8DB4FF` | 8.03:1 / 6.48:1（accentSoft） | 自选（仅用于交互链接/选中态） |
| 品牌墨蓝填充 `--accent-fill` | `#1554C0`（白字 **6.86:1**） | 6.86:1 | `#2A62D6`（白字 **5.50:1**） | 5.50:1 | 自选 |
| 错误/超时 `--cinnabar` on 浅底 | `#B3261E` on `#FCEAE8` | 5.63:1 | `#FF9B91` on `#40201E` | 7.17:1 | 自选（仅错误语义） |
| 警告 `--gold` on 浅底 | `#7A4D00` on `#FFF3D6` | 6.59:1 | `#FFD27A` on `#3B2F16` | 9.20:1 | 自选（仅警告语义） |

- **字号阶梯（`rem`，`tokens.md` Apple text 类型 + CSS 换算）**：Large Title `2.125rem`、Title 2 `1.375rem`、Headline `1.0625rem`（17px，字重 600）、Subhead `0.9375rem`（15px）、Footnote `0.8125rem`（13px）、Caption 1 `0.75rem`（12px）、Caption 2 `0.6875rem`（11px，底线）。无嵌入 SF 字体文件（`typography › Using system fonts`）。
- **布局 ASCII（compact 412pt）**：
```
┌──────────────────────────────────┐
│ 知序  知其理，明其序。  [调整] [◐]│  ← 导航/品牌区（无渐变）
│ ┌──────────────────────────────┐ │
│ │ 今日进度 0/6      ▓░░░░░░░░░ │ │  ← 墨色标题 + 墨蓝进度
│ │ 今日时长 0分  │ 次数 0 │ 动作 0│ │
│ └──────────────────────────────┘ │
│ ┌─────────────┐ ┌───────────────┐│
│ │▣ 训练计时   │ │▣ 成语辨析   ↻ ││  ← 5 / 7 非对称跨度、错位、纯白卡
│ │ 今日 0 分钟 │ │ 今日未生成    ││     图标中性墨色，正文墨色
│ │ [开始行测]  │ │ 去生成 →      ││  ← 只有主按钮是墨蓝填充
│ │ [开始申论]  │ │               ││
│ └─────────────┘ └───────────────┘│
│ ┌──────────────────────────────┐ │
│ │▣ 时政日报                  ↻ │ │  ← 12 列通栏阅读卡
│ └──────────────────────────────┘ │
│      ╭────────────────────╮      │
│      │ 首页  学习  统计  我的 │      │  ← 悬浮玻璃胶囊 Tab Bar（功能层）
│      ╰────────────────────╯      │
└──────────────────────────────────┘
```

- **Critique the plan（自检）**：这套方案会不会换个「外卖/健身」题目也原样适用？不会——核心识别点是**公文墨蓝（公文/批注墨蓝，非通用紫蓝或绿色）+ 简册秩序图标（三枚排列成序的竹简与一枚书签）+ 「序签」结构**（首页右上角「今日学习序」进度与六大四字模块卡片保持一致的左对齐网格骨架）。相比旧版去掉了 6 种彩色渐变与陶土朱砂装饰，颜色种类更少、每种颜色含义单一。
- **Trade-off 说明（显式需求 vs HIG 通用建议）**：`dark-mode › Best practices` 建议不设应用内深浅色开关，但用户任务书第十六章明确要求 App 支持浅色/深色模式，且 Android 用户习惯手动切换——故**默认设为 `system` 跟随系统**，同时保留首页/我的手动切换开关作为覆盖能力。同理，首次启动开源说明弹窗按任务书第十五章强制要求保留（非营销弹窗，只说明许可证、仓库与本地隐私），并提供清晰关闭与「不再提醒」。

---

### What works（保留）
- 底部 4 个 Tab 单词标签（`tab-bars › Best practices`：use single words whenever possible），从不隐藏或禁用 Tab；模块名称统一四字。
- 计时工作台的 `tabular-nums` 等宽数字与一屏切换结构（本次保持紧凑高度不破一屏）。
- 阅读内容（寓言故事、面试范文）保留衬线作为「阅读时刻」的文学性点缀，与界面控件的无衬线字体分工明确。
