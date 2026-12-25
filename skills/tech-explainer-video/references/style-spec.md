# 视觉规范（style-spec）

事实源：`assets/template/stage.html`（单文件，无外部依赖、无构建步骤）。本文件是它的说明书：
画布几何、色板、字号、动画协议、20 个模板（18 个 2D + 2 个 three.js 3D）的 `data` 契约，以及「怎么加第 21 个模板」。

风格来源：拆解 2026 年一期 B 站风格技术盘点视频（见 `examples/tech-explainer-video-2026/01-source-analysis.md`）——
纯黑底、2D 动效、高饱和语义色、底部 44px 白色硬切字幕、底部等宽分段进度条、ease-out 入场、浅色纸面摘录卡。

---

## 1. 画布与固定区

| 区 | 位置（px） | 说明 |
|---|---|---|
| `#root` | 1920 × 1080，`background:#000` | 全画幅；`overflow:hidden` |
| `#kicker` | `left:64 top:42 h:44` | 30px / 700 / 橙 `--orange`；`white-space:nowrap`；空串则透明 |
| `#stageWrap` | `left:0 top:94 w:1920 h:834` | **主舞台**：`flex center`，模板根放在这里；`y∈[94, 928]` |
| `#caption` | `left:40 right:40 bottom:62 h:62` | 44px / 700 / `#fff`；`line-height:62`；`nowrap`；`text-shadow:0 2px 10px rgba(0,0,0,.95)` |
| `#chapterbar` | `left:60 right:60 bottom:4 h:46` | 等宽 `flex:1` 分段；每段 = 4px 横线 + 18px 标签 |

**安全区**（`measure()` 的 `box` 判据）：带 `data-check` 的元素必须 `left ≥ 16`、`right ≤ 1904`、`top ≥ 0`、`bottom ≤ 944`
（底部让给字幕 + 章节条）。主舞台内容 `y∈[94, 928]` 恰好落在安全区里。

**模板通用宽度**：`hero 1760` · `bullets 1580` · `timeline 1760` · `bookPages 1660` · `quadrant 1520` ·
`layers 1700` · `tokens 1640` · `blockGrid 1720` · `steps 1680` · `formula 1680` · `stats 1680` · `table 1700` ·
`versus 1700` · `flow 1760` · `loopLayers 1700` · `paper 1760`（卡 1060）· `stateGrid 1700`。靠 `stageWrap` 居中。

## 2. 色板（`:root` 变量，模板按名字引用）

| 名字 | 值 | 语义（约定，不强制） |
|---|---|---|
| `orange` | `#FF9E2C` | 主强调：关键数字、active 状态、默认色 |
| `blue` | `#4F9CFF` | 中性对照 / 技术性维度 |
| `green` | `#3DDC97` | 节省 / 好结果（例：SWA） |
| `purple` | `#B08CFF` | 线性 / 状态类（例：Linear、stateGrid 右侧） |
| `yellow` | `#F6C453` | 注意 / 决定（例：TTT、DeltaNet） |
| `sparse` | `#FF8A3D` | Sparse 专色（橙红，与 `orange` 区分） |
| `red` | `#FF6B5E` | 否定 / 不省 / 风险 |
| `white` | `#FFFFFF` | 中性标签 / 徽章底 |
| `mute` | `#8B93A1` | 灰格 / 弱化 |

其它固定色：`--ink #F3F5F8`（正文）、`--bg #000`、`--panel #0B0D12`、`--line #232936`；
timeline 的轴标色 `#C9A86A`；note 文本色 `--mute`。

**纪律**：

1. **一个概念一个颜色，整篇不换**。例：SWA=绿、Linear=紫、Sparse=橙红、Full Attention=蓝/白、否定=红。
2. 颜色的「语义」写在讲稿里而不是只靠图例——`legend` 是辅助，文字才是事实源。
3. 例外：`paper` 模板是**浅色纸面**（`#F6F2E8` 底 / `#1E1B16` 字），故意与纯黑画面拉开层次（源片同款）。
4. 颜色用 `color-mix(in srgb, …)` 做透明度阶梯（边框 45–62%、底 8–16%、光晕 25–55%），不另写 rgba 常量。

## 3. 字体与字号阶梯

### 3.1 字体栈定义

- `--sans`（默认正文 / 标题 / 字幕，全篇继承自 `#root`）：
  `"Segoe UI","Inter","Helvetica Neue","Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC","Malgun Gothic","Yu Gothic UI","Noto Sans JP","Nirmala UI","Leelawadee UI","Microsoft Himalaya","Ebrima","Myanmar Text","Mongolian Baiti","Sylfaen",sans-serif`
- `--serif`（只给 `formula` 的 `.fm-expr` 用）：
  `"Cambria Math","STIX Two Text","Times New Roman","Songti SC",SimSun,"Noto Serif SC","Noto Serif JP",serif`
- `paper` 卡的正文自带一套衬线栈（不走 `--serif`）：`Georgia,"Times New Roman","Songti SC",SimSun,serif`
- 渲染前 `document.fonts.ready` 等系统字体就绪（build 步骤里已做）。

**字体栈组织顺序**：跨平台 UI 首选项（Segoe UI / Inter / Helvetica Neue / PingFang SC / Noto Sans SC）→ 本机（Windows 10/11 中文版自带）各脚本字体 → 通用族 `sans-serif`。
前一段保证拉丁与简体中文在 Windows / macOS 上都有确定的 UI 字形；后一段把非拉丁脚本的命中从「隐式回退」变成「显式定义」——不装第三方字体，
换机器时缺的族自动跳过。

### 3.2 本地字体（本机实测命中表）

测法：Playwright 打开 `stage.html` → `STAGE.mount()` 挂字样 → CDP `CSS.getPlatformFontsForNode` 读该节点实际命中的字体族
（2026-12-25，Windows 10.0.26300，Chromium；方法见 production-playbook §6）。下表是实测结果，不是猜的：

| 文字 / 字符 | 实际命中的本机字体（`--sans`） | 说明 |
|---|---|---|
| 拉丁 / 数字 / 标点 | Segoe UI（900 字重 → Segoe UI Black） | 栈首 |
| 希腊 / 西里尔 | Segoe UI | 与拉丁同族 |
| 阿拉伯文 | Segoe UI | 含 harakat 组合符号（如 U+064E） |
| 希伯来文 | Segoe UI | 含 niqqud |
| 简体中文 | Microsoft YaHei UI | 次选 Microsoft YaHei / PingFang SC / Noto Sans SC |
| 日语假名 | Microsoft YaHei UI（假名字形）；Yu Gothic UI / Noto Sans JP 后备 | 见纪律 5 |
| 韩文谚文 | Malgun Gothic | |
| 天城文（印地语等） | Nirmala UI | 也覆盖孟加拉、泰米尔等印度系文字 |
| 泰文 | Leelawadee UI | 加进栈之前是隐式回退到旧字体 Tahoma（见 playbook P15） |
| 藏文 | Microsoft Himalaya | |
| 吉兹文（阿姆哈拉语） | Ebrima | 也覆盖 N'Ko 等非洲文字 |
| 缅文 | Myanmar Text | 当前片未用，备着 |
| 蒙古文 | Mongolian Baiti | 当前片未用，备着 |
| 亚美尼亚 / 格鲁吉亚 | Sylfaen | 当前片未用，备着 |
| ① ② ③ 圈号 | Microsoft YaHei UI | |
| → × — … 符号 | Segoe UI（900 字重 → Segoe UI Black） | |
| emoji（🔤 ✍️ 🌍 📜） | Segoe UI Emoji | **不进 `--sans`**：显式加入会把 `↻`、`☑` 的字形抢去；保持隐式兜底 |
| 衬线公式（`--serif`） | Cambria Math（拉丁 / 希腊 / 数学）；中文 → SimSun | Noto Serif SC / JP 放在 SimSun 之后，只在缺宋体的机器上兜底 |
| `paper` 卡正文 | 拉丁 → Georgia；中文 → SimSun | `.pp-title / .pp-tag / .pp-src` 仍用 `--sans` |

**纪律**：

1. **非拉丁脚本字体显式写进 `--sans`，不靠隐式回退**：隐式回退实测会把泰文落到旧字体 Tahoma、换机器不可控；显式列出后可读、可测、可改。
2. **新加字体族前实测会不会抢字形**：`Segoe UI Historic` 会把阿拉伯短元音 U+064E 从 Segoe UI 抢走（前者含该符号字形），所以默认栈不写它；
   古文字（腓尼基 𐤀 等）题材要用时再临时加。`Segoe UI Emoji` 同理不进默认栈（会抢 `↻` / `☑`）。
3. **RTL 文字只放独立元素**（单独的单元格 / 整行 / `ghost`），不要和中文写在同一行——bidi 会把中文和标点一起重排。
4. `versus` 的 `ghost` 用拉丁 2–3 字母（`AR` / `HE` 之类），不拿 RTL 字形当大字水印。
5. **假名走 YaHei 而非日文字体**是顺序的必然结果（中文优先）：CJK 字体排在 `Yu Gothic UI` / `Noto Sans JP` 之前，
   假名命中 YaHei 的假名字形、汉字命中 YaHei 的简体字形。若某支片全篇日文，再把 `Yu Gothic UI` 提到 `Microsoft YaHei UI` 之前（会改变全部 CJK 字形，别在中文片里做）。
6. 附标类文字（天城 / 藏文）在 33px 表内能看清主形，但组合出的元音符号很小——要讲「附标长什么样」就放进 `hero` 大字或单独成 beat。
7. 12 种文字（汉 / 假名 / 谚文 / 拉丁 / 希腊 / 西里尔 / 阿拉伯 / 希伯来 / 天城 / 泰 / 藏 / 吉兹）在 `table`、`hero`、`bullets`、`timeline`、`versus` 里实测正常，
   无 tofu；harakat / niqqud 组合字符在表格单元格里不散架。**改 `--sans` 后要重渲涉及非拉丁文字的片子并复看 hold 帧**（本轮加 Leelawadee UI 后泰文命中变了，`writing-systems-12` 已重渲）。

| 用途 | 字号 / 字重 |
|---|---|
| `hero-big`（大数字） | 默认 168px / 900，`size` 可调（常用 120–190）；渐变大字 + 光晕 |
| `hero-title` / `hero-sub` | 66px / 800；36px / 500（max-width 1540） |
| 模板标题 `.ttl` | 58px / 800 |
| `note`（脚注） | 30px / 400–700，`--mute` |
| `bullets` 条目 | 42px / 500（高亮 `.on` 800 白、`.off` 42% 透明）；`tag` 24px |
| `layers` 名称 / 注记 | 31px / 800；25px / 700；行高 56px，行数 ≤ 8 |
| `blockGrid` 标签 / 格 | 24px；格宽自动 `min(48, …)`、高 `cw*0.66`（窄格 `cw*0.9`） |
| `steps` 标题 / 副文 | 38px / 800；25px；卡宽 330、min-height 210，3–4 张最佳 |
| `formula` 公式 / 标签 | 默认 58px 斜体衬线（`size` 可调）；标签 27px / 800 |
| `stats` 卡值 / 标签 | 112px / 900（值 >5 字符自动降到 88px）；31px；副文 24px |
| `stats bars` 标签 / 值 | 33px / 700（宽 300）；50px / 900（宽 220） |
| `table` 表头 / 单元格 | 27px / 700；33px / 600（首列 800 白）；`cell-c` 徽章 27px |
| `versus` 列头 / 条目 | 50px / 900；34px / 650（`nowrap`，每条要短）；水印词 420px 4.5% 白 |
| `flow` 节点 / 副文 | 38px / 800（nowrap）；23px；箭头 40px |
| `loopLayers` 层数 / 标签 | 30px / 900；27px / 700；每格 210×24 |
| `paper` 标签 / 标题 / 引文 | 22px 大写字距 2.5；38px / 800；30px / 1.62 行高 |
| `stateGrid` 标题 / 副文 | 36px / 800；27px；左块 30×30、右点 11×11 |
| `rank` 列头 / 条目 | 40px；条目名 40px / 800，序号 30px |

**空间不够时的第一反应是改 `data`（删字、拆 beat、换模板），不是缩字号**——缩字号会破坏全篇的节奏一致性。

## 4. 字幕与章节条

### 字幕 `#caption`

- 来源：`beat.caption || beat.say`；文案在 `normalizeStoryboard` 里 trim。
- 硬切（无淡入淡出），与源片一致；宽度上限 = `1920 − 80 = 1840px`。
- 实测容量（Segoe UI / 微软雅黑，44px / 700）：**约 41 个全角汉字**（48 个全角字 = 2112px 超宽）；
  拉丁/数字/空格更窄——`"Qwen 3.5：每组 3 GDN + 1 Gated Attn；Kimi K3：69 KDA + 24 MLA。"`（57 字）放得下。
- 字数粗闸 `LIMITS.maxCaptionChars = 60`；**真实判据是 DOM 宽度**：`measure()` 的
  `cap.scrollWidth > cap.clientWidth + 1` → 记入 `overflow` → `layout` 判据 FAIL。
- 写作建议：`caption` 写「能截图单独看懂」的一行；把 `say` 里的口语（「我们来看」「这一下就」）删掉，
  数字、模型名、术语保留。

### 章节条 `#chapterbar`

- `el = chapters.length` 段等宽（`flex:1 1 0`，每段 `padding: 0 2px 4px`），11 段时每段 ≈ 161px。
- 每段：`.line` 4px 圆角横线 + `.label` 18px / 600 单行（`nowrap`，**≤6 个汉字**，否则挤到邻段）。
- 状态：`done`（已过章）线 `#7A4316`、字 `#7d8797`；`now`（当前章）线 `linear-gradient(90deg,#FF8A2B,#FFB347)`、字 `#fff` 700；
  未来章 线 `#252b36`、字 `#5B6472`。`chapter=null` 的开场 beat：**所有段都是「未来」态**（无激活段）——与源片开场一致。
- 上限 12 段（`LIMITS.maxChapters`）；每章至少 1 条 beat。

## 5. 动画系统

**协议**：模板元素上写 `anim(type, delay[, {du}])` → 生成属性 `data-a` / `data-d` / `data-du`。
`bindAnims()` 对 `#root [data-a]` 逐个 `el.animate(KF[type], {duration: du*1000, delay: delay*1000, easing, fill:'both'})`
然后 `pause()` + `currentTime = 0`；`seek(t)` 把所有 `document.getAnimations()` 设为 `Math.round(t*1000)` ms。
**不依赖实时时钟，任意一帧可重复截**。

| type | 关键帧 | 典型用途 |
|---|---|---|
| `rise` | `opacity 0→1`, `translate 0 28px → 0 0` | 标题、卡片、标签 |
| `drop` | `opacity 0→1`, `translate 0 -26px → 0 0` | `paper` 下落（`du:0.7`） |
| `left` / `right` | `translate ∓40px → 0` | 列表条目、对照两列、stateGrid |
| `pop` | `opacity 0→1`, `scale .84→1` | 徽章、页卡、象限、节点 |
| `zoom` | `opacity 0→1`, `scale 1.14→1` | `hero-big` 大数字 |
| `fade` | `opacity 0→1` | 轴线、脚注、表格行、token 块 |
| `bar` | `scale 0 1 → 1 1`（origin left） | `timeline` 轴、`stats bars` 条（`du:0.7`） |

- 缓动统一 `cubic-bezier(0.16, 1, 0.3, 1)`；默认时长 0.55s（`bar` 0.6s）。
- **只用独立 transform 属性 `translate` / `scale` 和 `opacity`**，不写 `transform`——因为
  `quadrant`（`translateX(-50%)`）、`timeline` 的 item、`paper`（`rotate(-1.6deg)`）自带 `transform`，动画若写 `transform` 会把它覆盖掉。
- delay 阶梯：列表条目 0.11–0.14s/条；`flow` 节点 0.3s/个（箭头插 0.22s）；`steps` 0.12s/张；
  `timeline` item 0.12s/个、tick 0.07s/个；`bookPages` 页 0.055s/页、标签 0.18s/个。
- `span = max(delay + du)`（`STAGE.mount()` 的返回值）。实测 79-beat 样例：min 0.66s / max 2.40s / 均值 1.19s。
- 帧数换算（build）：`animFrames = ceil(span*fps)`，`frames = max(baseFrames, animFrames + round(0.25*fps))`
  ——动画结束时至少再留 0.25s 定格，避免被旁白截断。
- `hold.png` 在 `seek(span + 0.05)` 截（确保所有动画已到终态）。

## 6. 20 个模板的 `data` 契约

约定：`[x]` 必填；`{…}` 对象；`|` 多选一；所有颜色名见 §2；所有文本按纯文本渲染（`esc()` 转义，不需要 HTML）。
`arr(x)` 表示单值或数组都收。

### `hero`

```json
{ "big": "36 KB", "size": 156, "color": "green", "title": "43 层 SWA + 9 层 global",
  "sub": "100 万 token：208 GB → 36 GB", "chips": [{ "text": "省 27%", "color": "green" }], "emoji": "🎯" }
```
`big` 渐变字（`c-orange|blue|green|purple|red|white`）；`big` 与 `title/sub` 可只给其一。`title/sub/chips` 用于收尾金句。

### `bullets`

```json
{ "title": "为什么要动注意力", "items": [{ "tag": "算力", "text": "每层做 L×L 的注意力", "color": "orange" }],
  "note": "脚注一行", "active": 0 }
```
`items` 3–4 条最佳（每条 ≤ 40 字，42px 会换行）；`active` 指定高亮条（其余 `.off` 42% 透明）；`tag` 是条目前的彩色小标签。

### `timeline`

```json
{ "ticks": ["2月", "3月", "4月", "7月"],
  "items": [{ "tick": 0, "badge": "GLM", "name": "GLM-5", "side": "top", "color": "green" },
            { "tick": 1, "badge": "GPT", "name": "GPT-5.4", "side": "bottom", "color": "blue" }],
  "top": "闭源", "bottom": "开源" }
```
`tick` 是 `ticks` 下标（0 起），`side` `top|bottom`。**同一刻度同侧多 item 会横移 190px 避让**——尽量一 tick 一侧一个。
`ticks` 等分 1620px（宽 1760，左 70 起）。

### `bookPages`

```json
{ "title": "64 层里只有 16 层是 Full", "count": 8,
  "marks": [{ "from": 0, "to": 7, "kind": "dim", "label": "8 页一组" },
            { "from": 0, "to": 0, "kind": "glow", "color": "green", "label": "1 层 Full" },
            { "from": 1, "to": 7, "kind": "note", "color": "yellow", "text": "其余 7 层怎么填？" }],
  "foot": "脚注事实" }
```
`count` 页卡（建议 ≤ 12：96px/页 + 18px 间距 ≈ 114px/页，最多约 14 页）；`marks` 的 `from/to` 是页下标（闭区间）；
`kind`：`glow`（发光高亮）/ `flag`（插旗 🔖）/ `note`（贴便利签，`text` 必填）/ `dim`（压暗）；
`color` 给该范围页与标签染色；`label` 浮在页上方（`above:false` 放下方）；`note` 便利签挂在页下方 96px。

### `quadrant`

```json
{ "cells": [{ "title": "Sliding Window", "sub": "局部 · 省 KV", "color": "green" }, null, null, { "title": "Sparse" }],
  "xLabels": ["局部", "全局"], "yLabels": ["省 KV", "不省 KV"], "note": "脚注", "active": 0 }
```
`cells` 固定 4 格，顺序 **[左上 TL, 右上 TR, 左下 BL, 右下 BR]**：`xLabels[0]` 左（带 ←）、`xLabels[1]` 右（带 →）；
`yLabels[0]` 上（带 ↑）、`yLabels[1]` 下（带 ↓）。`y` 标签宽 150px 可换行；空位放 `null`。
`active` 高亮一格（其余 38% 透明）。

### `layers`

```json
{ "rows": [
    { "name": "Beam", "badge": "R", "note": "43 SWA + 9 global", "layers": [{ "key": "swa", "n": 43 }, { "key": "global", "n": 9 }], "noteColor": "green" },
    { "name": "Gemma 4", "repeat": 8, "seq": ["swa","swa","swa","swa","global"], "note": "5:1" }
  ],
  "legend": [{ "key": "swa", "label": "Sliding Window", "color": "green" }, { "key": "global", "label": "Full", "color": "blue" }],
  "focus": 0, "note": "脚注" }
```
一行的层序列有三种写法：`layers`（字符串逐字符 / `{key,n}` 压缩数组）、`repeat` + `seq`（重复 N 次）、`blocks[{key,n}]`。
`focus` 让其它行变暗；`badge` 是名字前的圆形小徽；行数 ≤ 7（行高 56 + 间距 16，主舞台高 834）。
一层一格：`flex:1`，600 层以上会细到 3px 以下——粗粒度用 `{key,n}` 或只画若干组。

### `tokens`

```json
{ "title": "一个 512 的滑动窗口", "count": 48,
  "marks": [{ "from": 0, "to": 47, "kind": "glow", "color": "green", "label": "窗口 512 token" },
            { "from": 48, "to": 63, "kind": "flag", "color": "orange", "label": "新 token", "below": true }],
  "labels": [{ "at": 5, "text": "t₀" }], "legend": [{ "key": "x", "label": "…", "color": "green" }], "note": "脚注" }
```
`count` ≤ 64 比较好看（每格 `min(62, …)`；48 格时约 27px 宽）。`kind`: `glow|flag|dim`（`dim` 20% 透明）；
`marks[].label` 浮在上方（`below:true` 放下方）；`labels[].at` 在格下方标下标；`legend` 同 `layers`。

### `blockGrid`

```json
{ "cols": 24, "topNote": "每行 24 个 token 块",
  "rows": [{ "label": "Full", "picks": [5,6,7], "fillTo": 23, "fillColor": "blue", "color": "orange" }],
  "legend": [{ "key": "x", "label": "选中", "color": "orange" }], "note": "脚注" }
```
每行 `cols` 个格；`picks` 是实心高亮格（选中/Top-k）；`vals[]` 是 0–1 的强度（热度）；`fillTo` 从 0 填到该下标（淡底）；
`color` 是行主色（picks 用它）。行数 ≤ 8。

### `steps`

```json
{ "steps": [{ "n": 1, "title": "为什么要省", "sub": "两个开销", "color": "orange" }], "active": 0, "note": "脚注" }
```
每张卡 330×≥210；3–4 张最佳（>4 张会挤出 1680 宽）；`active` 高亮。

### `formula`

```json
{ "lines": [{ "label": "DeltaNet", "expr": "S_{t} = S_{t-1}[c:green](I - β_{t} k_{t} k_{t}^{T})[/c] + β_{t} v_{t} k_{t}^{T}", "color": "yellow" }],
  "size": 58, "note": "读法：先擦再写" }
```
数学标记：`^{…}` 上标、`_{…}` 下标、`[c:color]…[/c]` 着色（`orange|blue|green|purple|yellow|red|mute|white`）。
`expr` 是 `nowrap`（1680 宽内），58px 时大约放得下 45–55 个字符——长的式子拆两行或降 `size`（如 48）。
`label` 是行首彩色标签（27px，`nowrap`）；`note` 也支持同一套数学标记。

### `stats`

```json
{ "kind": "cards", "items": [{ "value": "208 KB", "label": "每 token KV · 64 层", "sub": "小字", "color": "orange" }], "note": "脚注" }
```
`kind`：`cards`（默认）或 `bars`。
- cards：每卡 `min-width 320 / max-width 760`，2–4 张一行；`value` 112px（>5 字符自动 88px）；3 张最佳。
- bars：`items[{label, value, num, color}]`，`num` 缺省从 `value` 里抠数字；`max` 默认 = 最大值（否则按比例）。
  标签宽 300、值宽 220、条高 38；3–5 条。

### `table`

```json
{ "cols": ["模型", "参数 / 激活", "省计算", "省 KV", "机制"],
  "rows": [[ "Gemma 4", "—", { "t": "SWA", "color": "green" }, "5:1 · global NoPE" ],
           { "cells": ["DeepSeek V4", "1.6T / 49B"], "hi": true, "color": "sparse" }],
  "focusRow": 0, "note": "脚注" }
```
`cols` 可以是字符串或 `{t}`；`rows` 可以是纯数组（自动包 `{cells}`）或 `{cells,hi,color}`；
单元格是字符串或 `{t,color}`（`color` → 彩色徽章 `cell-c`）或 `{t,c}`（纯着色文字）。**所有单元格 `nowrap`** → 5–6 列、每格 ≤ 12 字；
行数 ≤ 7（33px 字 + 34px 内边距 ≈ 76px/行）。

### `versus`

```json
{ "left": { "title": "美国", "sub": "算力充裕", "color": "blue", "ghost": "US",
            "items": [{ "text": "盯着架构效率", "color": "blue" }] },
  "right": { "title": "中国", "sub": "算力受限", "color": "orange", "ghost": "CN", "items": ["…"] },
  "foot": "脚注事实" }
```
两列等宽 1700、高 600；`items` 每条 `nowrap`（34px，列宽约 760 → 每条约 ≤ 18 个汉字）；每列 3–5 条。
`ghost` 是 4.5% 白水印大字（拉丁 ≤3 字母，420px，长一点会自然出血到画外）；**汉字**按字数自动缩：单字 420px、双字 380px、三字 253px（= `min(420, 760 / 字数)`，且 `nowrap` 不换行）；`foot` 在底部 34px。

### `flow`

```json
{ "nodes": [{ "label": "DeepSeek-V3.2", "sub": "DSA", "color": "blue" }, { "label": "V4", "sub": "CSA / HCA" }],
  "active": 0, "note": "脚注" }
```
横向节点链（`nowrap`），每个节点 `min-width 190`、`padding 20/30`、箭头 `→` 夹在中间：**≤ 5 个节点**（6 个会挤出 1760）。
`label` 38px `nowrap`（≤ 10 字符）；`sub` 23px。`active` 高亮一个节点。

### `loopLayers`

```json
{ "blocks": [{ "label": "shared", "times": 1, "count": 6, "color": "blue" },
             { "label": "loop ×4", "times": 4, "count": 6, "color": "orange" }],
  "note": "脚注" }
```
每列 = 一摞 `count` 个横条 + 顶部 `↻ ×times`（`times=1` 显示 `×1` 且压暗 `.off`）。2–4 列；每列最多 ~14 条（高度 24×count + 间距）。

### `paper`

```json
{ "tag": "论文摘录", "title": "MiniMax M2 技术博客", "quote": "…**粗体高亮** 的关键句…",
  "source": "出处 · 2026-10", "stamp": "M2", "stampColor": "orange", "rotate": -1.6 }
```
浅色纸卡 1060 宽、`rotate` 度（默认 −1.6）；`quote` 支持 `**粗体**`（橙色荧光下划线）与 `\n` 换行；引文控制在 ~140 字以内；
`stamp` 是右下角印章（弯曲 −5°，62px）。

### `stateGrid`

```json
{ "left": { "title": "RNN 的隐状态", "count": 24, "sub": "定长向量", "color": "blue" },
  "right": { "title": "线性注意力的状态", "size": 16, "sub": "d×d 矩阵", "color": "purple" },
  "note": "脚注" }
```
左：`count` 个 30×30 方块（>20 自动折两行，宽 560）；右：`size×size` 个 11×11 点阵（默认 16 → 256 点，建议 ≤ 20，否则溢出）；
中间是灰色 `vs`。

### `rank`

```json
{ "cols": [
    { "title": "准确率", "sub": "1M RULER", "color": "green", "items": [{ "name": "Kimi-Linear 48B", "hi": true }] }
  ], "note": "脚注" }
```
每列 `title/sub` + 若干条 `{name, hi, color}`（`#1 #2 #3` 序号自动）；2–3 列（列间距 90，条目 `min-width 300`）；每列 3 条最佳。

### `globe3d`（three.js 地球：分布 / 传播 / 路线）

```json
{ "title": "五大语系，各占一片", "note": "黄色弧线是南岛语系最远的一跳：从台湾到马达加斯加",
  "focus": 1, "yaw": 75, "tilt": 14, "sweep": 1.15, "dir": 1, "span": 2.6,
  "markers": [
    { "lat": 33, "lon": 95, "label": "汉藏语系", "sub": "普通话 · 藏语 · 缅甸语", "color": "orange", "ring": true },
    { "lat": 48, "lon": 38, "label": "印欧语系", "sub": "英语 · 印地语 · 俄语", "color": "blue" }
  ],
  "arcs": [{ "from": 1, "to": { "lat": -19, "lon": 47 }, "color": "yellow", "width": 0.018 }] }
```

| 字段 | 缺省 | 说明 |
|---|---|---|
| `title` / `note` | 无 | 顶部大标题 / 底部脚注（都挂 `data-check`，`note` 延迟 0.9s 淡入） |
| `markers[]` | — | `{lat, lon, label, sub, color, ring}`：`lat/lon` 是经纬度度数（北纬/东经为正）；`label` 大字、`sub` 小字；`color` 缺省时节点 focus 用 orange、其余蓝，标签 focus 用 orange、其余白；`ring` 给该点加脉冲环（focus 自动有） |
| `focus` | `-1` | 拿大号标签 + 大点 + 脉冲环的 marker 下标 |
| `yaw` | 无 | **结束视角的经度（度）**。给了就按它转，不给就自动把 `focus` 那个点转到正面——想让多个 marker 同时可见就显式写 `yaw`（落在 ±47° 内才不淡出） |
| `tilt` | `14` | 地球倾角（度） |
| `sweep` | `1.15` | 入场时横向扫过的弧度（rad） |
| `dir` | `1` | 入场方向：`1` 由西向东扫，`-1` 反过来 |
| `span` | `2.6` | 动画时长（秒）；`arcs` 第 i 段延迟 0.5 + i×0.16s 起笔，用剩余时长画完（`drawRange` 从 0 揭开） |
| `arcs[]` | — | `{from, to, color, width}`；`from` / `to` 可写 marker 下标（整数）或 `{lat, lon}`；弧线是 `TubeGeometry` 沿球面二次贝塞尔抬起，`drawRange` 逐帧揭开 |

球体 R=2.0、相机 (0,0,8.4)、FOV 34；球面是纯色深海军蓝 + 经纬网 + 760 个斐波那契分布的点（无底图贴图，离线可用）。
标签 `dy`：focus −74px、其余 −50px（在点上方），第 4 行 `layoutLabels()` 贪心防重叠后 clamp 在 [34, 788]。

### `tree3d`（three.js 谱系树：一个根 → 3–4 枝 → 叶）

```json
{ "title": "印欧语系的一棵小树", "note": "另有希腊语族、凯尔特语族等分支",
  "focus": 0, "sweep": 1.0, "dir": 1, "span": 2.8,
  "root": { "label": "原始印欧语", "sub": "各语族的共同祖先", "color": "orange" },
  "branches": [
    { "label": "日耳曼语族", "sub": "往北一枝", "color": "blue",
      "children": [{ "label": "英语" }, { "label": "德语" }, { "label": "瑞典语" }] }
  ] }
```

| 字段 | 缺省 | 说明 |
|---|---|---|
| `root` | — | `{label, sub, color}`：根节点球 + 光晕，标签大号（`dy:0`，压在根上） |
| `branches[]` | — | `{label, sub, color, children[]}`：3–4 枝最佳（绕 y 轴等分圆周），`dy:-36`；每条 `children` 2–4 个 `{label, sub, color}`（`dy:30`，小号 `sm`） |
| `focus` | `-1` | 把第 focus 枝转到正面（结束视角 `endY = −focus/n × 2π`）；不给就停在 0° |
| `sweep` / `dir` | `1.05` / `1` | 入场时整棵树绕 y 轴扫过的弧度与方向 |
| `span` | `2.8` | 动画时长（秒）：根 → 枝 → 叶依次出现，连线逐段长出 |

相机 (0, 2.2, 8.4) 俯视 `lookAt(0, 0, 0.4)`；枝半径 R1=2.0、叶半径 R2=3.3。
节点半径：根 0.17、枝 0.10、叶更小；标签 8 个以内观感最好（再多就会挤，靠 `layoutLabels()` 推开）。

**3D 共同约定**（两者一样）：

- 数据里所有字段走 `esc()`，`color` 用 §2 的名字（`orange / blue / green / purple / yellow / red / white`）；
- 渲染在 `#gl` 画布（top:94px、1920×834），叠加在 `#stageWrap` 之上；`#root` 里是标题 + 标签 overlay + 脚注；
- 每帧只依赖 `seek(t)` 传入的 `t`（`group.rotation`、`arc.drawRange`、`ring.scale`、标签位置全部由 `t` 求值），可任意重复截；
- WebGL 不可用（`GL3.available()` 假）时不报错，改写 `gl3Fallback()` 的 2D 列表（标题 + 每项一行 `label sub`）；
- 标签元素带 `data-check`，`measure()` 会按 `box` 判据量它们是否出界；`globe3d` 的标签转到背面时 `display:none`（阈值 `facing<=0.02`），`facing` 0.02→0.18 渐显（`tree3d` 是固定树形，不隐藏）。

## 7. 版式检查 `STAGE.measure()`

返回 `{ overflow: [{kind, text, need, have}], caption, captionChars }`：

| kind | 判据 |
|---|---|
| `caption` | `cap.scrollWidth > cap.clientWidth + 1`（> 1840px 宽） |
| `box` | `[data-check]` 元素 `left<16 \| right>1904 \| top<0 \| bottom>944` |
| `scroll` | `[data-check]` 元素 `scrollWidth > clientWidth + 2`（内容被自身盒子裁掉） |

- 当前挂钩 `data-check` 的：`#caption`、`#kicker`、`hero` 的 `big/title/sub`、`bullets` 的 `.ttl`、
  `bookPages` 的 `.ttl`、`tokens` 的 `.ttl`、`globe3d` / `tree3d` 的 `.gl3-title` 与全部 `.gl3-lab` 标签。**其余模板的宽内容（`formula` 的 `expr`、`table` 的 `td`、
  `versus` 的 `item`、`flow` 节点、`stats` 卡值等）没挂钩** → 它们 `nowrap` 溢出不会自动报，靠人眼抽帧。
- 加钩子很简单：给模板里那个元素的字符串拼上 ` data-check`（注意不要破坏 `anim()` 生成的其他属性）。
- **为什么 caption 用 `scrollWidth`**：`text-align:center` + `nowrap` 时文字往两侧溢，左溢不计入 `scrollWidth`，
  但右溢计——实测 42 个全角字起 `scrollWidth` 就 > 1840（42×44 = 1848）。

## 8. 加第 21 个模板

1. 在 `stage.html` 的 `T.<name> = function (d) { … return html }` 写生成器（纯字符串拼接，`esc()` 转义）；
   需要动画就挂 `anim(type, delay)`，需要被 `measure()` 量到就挂 `data-check`；
   **3D 模板另走一条路**：在 `GL3` IIFE 里写 `build<X>(d)` 返回 `{scene, span, labels, tick(t)}`，在 `afterMount` 的 kind 分叉里挂上，`T.<name>` 里调 `GL3.available()` 分叉出 2D 兜底；`tick(t)` 里不要引入 `Math.random` / `requestAnimationFrame` / 实时时钟；改了 `vendor/three.min.js` 或 `stage.html` 都会让 `stageHash` 变（全量重渲）；
2. 在 `<style>` 加该模板的 CSS（宽度对齐 §1 的通用宽度，颜色用 `var(--c)` / `var(--color)` 体系）；
3. 在 `scripts/lib/storyboard.mjs` 的 `TEMPLATES` 数组里注册名字（build 校验白名单）；
4. 在 `references/style-spec.md` 的 §6 补 data 契约（本表），在 `SKILL.md` 的模板表补一行；
5. 跑干测：`normalizeStoryboard` 过、`measure()` 零溢出、看一眼 `span()`；写一条该模板的 beat 进临时 storyboard 截帧人眼看；
6. 在 `test/tech-explainer.test.ts` 的模板覆盖断言里，它是 `TEMPLATES` 的一员（`TEMPLATES` 长度变了要同步改断言）。

注意：改了 `stage.html` 会让 `stageHash` 变 → **全部 beat 的片段缓存失效**（`clipHash` 含舞台哈希），会全量重渲。
所以尽量把模板调稳定再出长片；如果只想改一个模板，改完就重跑全片（几分钟，见 production-playbook 的实测耗时）。
