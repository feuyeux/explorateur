---
name: league-weekly-report
description: >
  Produce a newspaper-style weekly report for the five default teams across the
  top five European leagues: pull each team's most recent finished match (a
  rolling window ending at the issue date — deliberately not clipped to the
  natural week, which leaves pages blank when the report goes out early in the
  week) plus its last few results from official league / UEFA / club surfaces,
  pull all five league
  standings (official site first, explicitly downgraded where no official
  machine-readable table exists), assemble a six-page layout model (one page per
  team, page 6 = the five leagues' table), lay each team page out as HTML on
  that team's own brand colour, render to 1080×1440 PNG through the poster
  runtime, and check every number on every page against its source. Facts only
  come from official pages — when a narrative quote or a standing cannot be
  sourced, the page says so and stays blank rather than inventing one. Ships
  the five default teams (AC Milan / FC Barcelona / Liverpool / Borussia
  Dortmund / Paris Saint-Germain) with their registry entries, brand colours
  and per-league fact-source adapters. Use when the user wants a football
  weekly / a club week-in-review / a league roundup as printed pages or a
  小红书 multi-page post. Not for narrated match-recap videos (that line was
  retired — use `multilingual-video-poetry` for subtitles over a real master),
  not for poster or card layout in general (`one-page-poster`), not for
  writing publish copy (`publish-copy`), not for actually posting
  (`multilingual-video-publishing`), and not for music or general sports
  graphics.
---

# 五大联赛周报

做一份**报纸样式的联赛周报**：五个队各一页，第 6 页是五联赛排名。产物是 **6 张 1080×1440 的静态版面 PNG**。

**口径：每队取「截至基准日的最近一场已完赛」，不按自然周截断。** 旧的「本周 = 基准日所在自然周」在周初会把刚踢完的那场切掉（周一至周三出报，五队里常有两三队只能留白）。现在窗口是滚动的：回溯 120 天抓事实、前瞻 14 天取赛程卡，头条第 1 场取窗口内最晚的一场，左栏「近期赛果」列最近 3 场（`--recent` 可调）。**版面文字里不出现「本周」**——一场比赛可能是三周前的，日期照实印在版面上。

版面参照「RO﻿SSONERI Weekly」那一版：顶部日期行 → 大报头 → 黑色信息条 → **左文右档**的头条区（左：标签 + 大字比分 + 对阵 + 正文；右：**官方赛果存档 + 官方积分榜切片**）→ 翻页看点 → 底部赛程卡（**栏数按实际卡数**，1 张占满整行）。

**右档那一块在参考图里是官方比赛照，本版不抓照片**（版权 + 可复现性），换成官方事实表与积分榜切片——同样是事实，且可 diff。**「翻页看点」列的是其余 5 页的真实摘要**（数字全部由已建好的页派生），不是栏目占位。

**每个队页的背景色是该队的主色调**（`teams.json` 的 `brand.primary`：米兰红 / 巴萨酒红 / 利物浦红 / 多特黄 / 巴黎深蓝）。所以版面文字色必须随底色走——黄底配深字、红底配浅字，否则多特的黄底上白字看不见（`build_pages.py` 按 WCAG 对比度算，不按颜色名猜）。

## 一条线跑通

```bash
cd <项目根>/                       # 产物落这里，不是仓库根

# ① 最近一场 + 近期赛果（五个默认队；--recent 默认 3，--lookback-days 默认 120）
#    有官方赛报要人工补漏时加 --supplement <json>（每条候选必须带 source_url）
python3 <skill>/scripts/resolve_week.py --asof 2026-12-05 \
    --supplement supplement-milan.json --out build/week.json

# ② 五联赛积分榜
python3 <skill>/scripts/standings.py --out build/standings.json

# ③ 组装 6 页版面数据模型
python3 <skill>/scripts/build_report.py --week build/week.json \
    --standings build/standings.json --out build/report.json

# ④ 出版面 HTML
python3 <skill>/scripts/build_pages.py --report build/report.json --out build/pages/

# ⑤ 渲成 PNG
python3 <skill>/scripts/render_pages.py --pages build/pages/ --out build/png/

# ⑥ 判据机检（数字对账 / 降级标注 / 尺寸 / 底色）
python3 <skill>/scripts/check_pages.py --report build/report.json --png build/png/

# ⑦ 发布词数字溯源表（交给 publish-copy 的事实源）
python3 <skill>/scripts/build_publish_facts.py --week build/week.json \
    --standings build/standings.json --report build/report.json \
    --out publish/facts.json
```

一条命令跑全部离线回归：

```bash
python3 <skill>/scripts/verify_all.py            # 9 环 selftest
python3 <skill>/scripts/verify_all.py --report build/report.json --png build/png/
```

## 支持哪些球队 / 联赛

球队与联赛是**注册表**，不是正文：`assets/teams.json`（队伍 + 队色 + 版面字段）× `assets/leagues.json`（联赛适配器 + 积分榜适配器）。新增一支球队 = 加一条注册表 + 一个联赛适配器，**不改本文件的正文**。

**默认阵容 = 五大联赛各一支**（`teams.json` 的 `default_lineup`）：意甲 AC米兰 / 西甲 巴塞罗那 / 英超 利物浦 / 德甲 多特蒙德 / 法甲 巴黎圣日耳曼。**国际米兰不在默认阵容里**——遇「米兰德比」这类同场对决，主角取主队 AC米兰。`role=target` = 在默认阵容里，`role=baseline` = 只保留注册、默认不做。

队页顺序 = **意甲 → 西甲 → 英超 → 德甲 → 法甲**（第 1–5 页），第 6 页是五联赛排名。

## 前置输入契约

| # | 必须明确 | 缺了会怎样 |
|---|---|---|
| 1 | **基准日**（截至哪天） | 取「截至这一天的最近一场已完赛」（滚动窗口，不按自然周截断）。没有基准日就没法定「最近」相对哪天 |
| 2 | **要出哪几队** | 默认 = 五大联赛各一支（`default_lineup`）；换队就换 `--teams` |
| 3 | **发布口径**（只出素材 / 也出发布词） | 只出素材就是到第 ⑤ 步；要发布词就得跑第 ⑦ 步出 `facts.json` |
| 4 | **数据缺口怎么办**：留白还是人工补 | 默认**留白**。要补就走 `--supplement <json>`：只收**官方源**事实、每条候选必须带 `source_url`（缺一条就退 2，不补半条），补了什么逐条留在报告里可回查。**本 skill 不补数字**——编出来的名次比没有更糟 |
| 5 | **引语来源纪律**：只用官方页已有叙述 | 取不到就留白降级，**不许改写或翻译官方原话**（改写就是二次创作，不是事实） |

第 1 与第 2 项由 `resolve_week.py` 一步产出：它把「截至基准日的最近一场 + 最近 N 场」解析成一份报告，每队都带**选取依据**（`selection_basis`）与**数据面缺口**（`gaps`）。数据面缺口写进 `gaps`，**不冒充「近期无已完赛」**。

`resolve_week.py` 的三个旋钮：`--asof`（基准日）、`--recent`（近期赛果列几场，默认 3）、`--lookback-days`（回溯窗口，默认 120）。回溯窗口只是**抓取范围**，不是「必须有比赛」的断言——窗口内确实没有已完赛时如实报 `no_finished`。

**已知的两块硬缺口**（自动路径填不上，靠 `--supplement`）：意甲联赛面在本环境抓不动；欧联比赛 id 无法通过 UEFA 列表接口发现。补录文件里每条候选要有 `home` / `away` / `date` / `score` / `finished` / `source_url`——**只抄官方原文，原文没写的轮次/场地留 null**。

## 事实源纪律

- **比赛（日期 / 对阵 / 比分 / 赛事 / 轮次）**：该联赛的官方站与俱乐部官网；跨赛事（欧冠 / 欧联）用 UEFA 官方接口。URL 模板与各联赛的实抓结论在 `assets/leagues.json` 与[references/league-fact-sources.md](references/league-fact-sources.md)，**不要凭印象拼链接**；
- **联赛排名与积分**：各联赛官方站的积分榜页。**官方站抓不到就显式降级**（法甲：ligue1.com 抓不到表格数据 → 退维基），并在产物里写 `degraded` + `degraded_reason` + `source_kind`——**版面必须标出降级，不许把维基的数当官方数印出去**；
- **引语与场外叙述**：**只用官方页已有叙述原文**。改写、翻译、润色都不算「已有叙述」——那是二次创作，不能当事实入版；
- **本页报头 / 城市行 / 队色**：来自 `teams.json` 的**版面字段**，是编辑口径不是事实断言；
- **球员称呼**：球衣印字 ≠ 称呼口径由 `check_roster.py` 判决（见下节）。

**取不到就留白。** 每一处留白都写进 `report.json` 的 `gaps` 与页面的 `degraded` 标记，**不许用占位数字假装有**。

## 五联赛积分榜：四种形态，四套解析

`standings.py` 的存在理由就是这个——**形态不同，解析器就不同**，不许套同一套：

| 联赛 | 形态 | 坑 |
|---|---|---|
| 英超 | markdown 表 | 队名列是「徽章 alt + 简称 + 全名」三段拼接（`LiverpoolLiverpool`）；Pos 列带 `<br>` 与 aria 文本 |
| 德甲 | markdown 表 | 胜平负挤一列（`7-3-1`）、进失球挤一列（`18:9`） |
| 意甲 | markdown 表 | POS 与 CLUB 挤在同一列；路径必须带 `/serie-a`（根路径 404） |
| 西甲 | **扁平序列** | 不是 markdown 表：表头与每个值各占一行；路径是 `/standing` 单数（复数 404） |
| 法甲 | HTML 表（**降级源**） | 官方站抓不到 → 维基赛季页；⚠️ 维基是静态页，**必须直连抓 HTML**，firecrawl 对它只抓回导航壳 |

**URL 里的占位符必须填掉**：填不掉就是抓了一个不存在的页面，而那个页面往往返回 200 + 一个没有表格的壳——错误信息会指向「页面结构变了」，而真相是 URL 错了。

**抓取要重试**：firecrawl 偶尔返回渲染未完成的半截页面（退出码 0、文件在、没有表）。那种失败重抓就好，**不许把半截页面报成「事实源改版」**。

## 版面契约

版式细节（字号、间距、栏目顺序、底色规则）见 [references/page-layout.md](references/page-layout.md)。三条最要紧的：

1. **每队页背景色 = 该队 `brand.primary`**（用户口径）。文字色按 WCAG 对比度算：亮底配深字、深底配浅字；
2. **黑色信息条永远深底浅字**，不随队色变——参考图那一段就是黑条；
3. **取不到的数据留白**：名次写「未取到」、赛程卡写「数据缺口，不填占位」，**不写 0、不写 N/A**；
4. **「近期没比赛」与「最近一场没取到」分两套措辞**：数据缺口写「最近一场赛果未取到」，确实没比赛写「近期没有已完赛比赛」。混写会让同一页自相矛盾——读者以为近期真没比赛，而真相是数据没拿到；
5. **版面不许出现「本周」口径**：取的是最近一场，可以跨周。写了「本周已完赛 N 场」而读者手里那场是三周前的，比留白更糟（`check_pages.py` 机检）。

## 验收判据

| 判据 | 怎么判 | 落点 |
|---|---|---|
| 六页齐、顺序对 | 5 队页 + 1 排名页，队页顺序 = 默认阵容顺序 | `check_pages.py` |
| 队页底色 = 本队主色调 | **实测 PNG 左上角像素**（不是只读 JSON） | `check_pages.py` |
| 每个数都有出处 | 名次 / 积分 / 场次 / 比分逐个对回事实源 | `check_pages.py` + `build_publish_facts.py` |
| 降级显式标注 | 用非官方源的联赛，页面必须出现「降级源」 | `check_pages.py` |
| 留白纪律 | 名次空则积分也空；未赛场次不填比分 | `check_pages.py` |
| **「近期没比赛」与「最近一场没取到」不混写** | 数据缺口页写「最近一场赛果未取到」，真没比赛写「近期没有已完赛比赛」——同一页两套说法就是自相矛盾 | `check_pages.py` |
| 头条不许与比分矛盾 | 有比分就不许同时写「近期无已完赛」 | `check_pages.py` |
| **版面不许残留本周口径** | 正文 / 选取说明里出现「本周已完赛」「本周无已完赛」即 FAIL（取的是最近一场，可跨周） | `check_pages.py` |
| 近期赛果首行 = 头条 | 左栏「近期赛果」第 1 行的比分必须与 104px 大字一致（两块数字串行即 FAIL） | `check_pages.py` |
| 赛程卡不许出现别队的比赛 | 整联赛结果面必须按队过滤；残缺场次（缺一方）不得入版面 | `resolve_week.py` + `build_report.py` + `check_pages.py` |
| 翻页看点不许指向自己 | 每页列其余 5 页，行号 = 版号 | `build_report.py` + `check_pages.py` |
| 尺寸 | 每张 PNG 恰好 1080×1440 | `render_pages.py` + `check_pages.py` |
| 球员称呼口径 | 页面文案不许念球衣印字 | `check_roster.py` |
| 发布词数字可溯源 | `feuille copy check --facts publish/facts.json` | `publish-copy` skill |

⚠️ **机检只管「一致」，人眼管「正确」。** 版面好不好看、引语贴不贴切、留白得不得体——机检判不了，**交付前必须亲自打开 PNG 看一遍**。

## 球员称呼：球衣印字 ≠ 称呼

官方页面上最先被读到的是**球衣印字**（HAKIMI），而中文该用的是**约定俗成的称呼**（阿什拉夫）。照着印字写词，球迷看到「哈基米右路起球」——名字没错、人也没错，但这名球员在中文里不这么叫。这是**称呼口径**错误，不是翻译错误。

名单契约（每队一份 `players.json`）：

```json
{"players": [
  {"shirt": "HAKIMI", "shirt_zh": "哈基米", "call": "阿什拉夫",
   "full": "阿什拉夫·哈基米", "pos": "右后卫", "team": "巴黎圣日耳曼", "no": 2}
]}
```

判据：`shirt_zh` 与 `call` 不同的球员，**`shirt_zh` / `shirt` 不许出现在页面文案与发布文案里**；唯一例外是完整出现在 `full` 里（首现给全名是合法的）。`shirt_zh == call` 的球员（印字就叫这个名）不触发判据。名单缺 `call` = 退出码 2，不静默放过。

```bash
python3 <skill>/scripts/check_roster.py --roster players.json --pages build/pages/
python3 <skill>/scripts/check_roster.py selftest
```

## 边界

**本 skill 只出 6 页版面 PNG 与发布词素材**，不碰发布执行、不碰视频。

**不做 / 转交**：

- 写发布词（标题 / 正文 / 话题标签）→ `publish-copy`（事实源用本 skill 产的 `publish/facts.json`）
- 真的点发布、建合集、回列表核验 → `multilingual-video-publishing`
- 通用海报 / 单页排版 / 字体子集 → `one-page-poster`
- 实拍母版压字幕、配文视频 → `multilingual-video-poetry`
- 生成 BGM 床 / 定床位 → `bgm-bed`（周报是静态版面，无音轨）
- 人物小传 / 多幕评书成片 → `storyteller-video`
- **AI 行业的日报 / 每日报纸版面** → `ai-daily`（同为报纸版式，但信源是 29 家 AI 媒体与官方博客，六栏目是模型/论文/工具/开源/基建/政策，**不收足球**）

**⚠️ 视频线已退役。** 本 skill 曾经叫 `match-recap-video`，做的是「集锦母版 → 旁白解说成片」——那条线**整体废弃**：比分牌实测映射、逐窗写词、TTS 校窗、字幕卡烧录、混音装配那一整套视频能力已从本 skill 删除。**要解说视频 → `multilingual-video-poetry`**（实拍母版配文线）；要海报驱动的成片 → `karaoke-video`。

## 代码归属

拥有模块：（无）

本 skill 是**纯说明书 + 脚本**：事实源解析、版面组装、渲染编排与判据机检都在本目录的 `scripts/` 里（Python，见下节豁免口径），**不拥有任何 `packages/` 模块**。渲染能力（浏览器解析、字体、像素管线）全部走 `@feuille/poster` 与 `@feuille/core` 的唯一实现，**不另写一份**。事实源见 `usine/ownership.json`，由 @feuille/gate 的 vitest 门禁（`pnpm verify`）与本段双向机检。

## References

- [references/league-fact-sources.md](references/league-fact-sources.md) — 五联赛官方站实测矩阵：URL 模式、事件流形态、积分榜形态、坑
- [references/page-layout.md](references/page-layout.md) — 版面契约：栏目顺序、字号、底色规则、留白纪律
- [references/weekly-batch.md](references/weekly-batch.md) — 周产线：多队并发、产物落位、失败处置
- [references/publishing-and-covers.md](references/publishing-and-covers.md) — 发布词口径与素材交付清单
