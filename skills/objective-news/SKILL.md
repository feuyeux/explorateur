---
name: objective-news
description: >
  12 语客观新闻网页：每日一期，只收最近 24 小时，每语种用它自己的文字客观展示使用该语种的前 5 国国内时事（目标语 + 完整中文对照），每条收录来源地址与文字摘要。
  Not for 足球周报（`league-weekly-report`）、AI 行业日报（`ai-daily`）、单页海报排版（`one-page-poster`）或实际发布（`multilingual-video-publishing`）。
---

# 12 语客观新闻（objective-news）

每天出一期**多语种新闻网页**：抓 12 个语种的国内新闻信源 → 24 小时窗 → 跨源聚簇 →
LLM 写目标语中性摘要 + 中文对照（每条必有中文对照，摘要不合格时退为中文标题直译）→
每语种一页 + 总览 → 门禁。**只出网页，不产视频、不产音频、不碰发布执行、零 H3 额度。**

**语种顺序**：`one-page-poster` §Conventions 的 12 语种规范序**去掉中文、末尾追加意大利语**
（en, de, fr, es, ru, el, hi, ar, he, ja, ko, it）。规范序的唯一事实源在 `one-page-poster`，这里只引用不重抄。

**「使用该语种的前 5 国」**：每语种按人口 / 媒体影响力取前 5 国；不足 5 国的语种**如实少列**
（希腊语 2 国、印地语 1 国、希伯来语 1 国、日语 1 国、韩语 1 国、意大利语 2 国），不拿侨民媒体凑数。

## 快速开始

- 示例：出今天一期 12 语客观新闻网页。
- 输入：产物目录（默认 `examples/objective-news/<YYYY-MM-DD>`）；可选 `--langs en,hi` 只出部分语种。
- 交付：`index.html` 总览 + `news-<locale>.html` × 语种数 + `items.json` 台账（每条含来源地址与文字摘要）。
- 验收：`build_news.mjs` 末尾 `check_news.mjs` 全 PASS（含 selftest：好数据放行 + 15 个凿洞必被抓）；`pnpm preview:news` 出 PNG 后亲自核验 RTL（阿/希）与天城文版面。

## 一条线跑通

```bash
# 在 explorateur 仓库根运行（用 tsx 运行：脚本引用 core 的 TS 模块）

# ① 出报（默认 24h 窗；抓取 → 聚簇 → 改写 → 渲染 → 门禁；红即退出码 1）
pnpm exec tsx skills/objective-news/scripts/build_news.mjs

# ② 门禁反向验证（好数据先过，再逐个凿洞，每个都必须被抓）
pnpm exec tsx skills/objective-news/scripts/check_news.mjs

# ③ 版面截图预览（人眼核验口）
pnpm preview:news --dir examples/objective-news/<YYYY-MM-DD>
```

**默认落位**：`examples/objective-news/<YYYY-MM-DD>/`（内容产物不入库——根 `.gitignore` 的 `examples/` 兜底）。
输出目录已存在且没给 `--force` → 退出 2，拒绝覆盖。

旗标：`--hours`（默认 24）、`--out <dir>`、`--langs en,de`、`--rewrite-quota 10`（每语种成稿上限）、
`--no-llm`、`--force`。

### 产物

| 文件 | 是什么 |
|---|---|
| `index.html` | 12 语总览导航：每语种一卡（旗、中文名、目标语名、条数、信源可达数、头条） |
| `news-<locale>.html` × 12 | 该语种版面：报头 → 按国家分组的条目 → 信源台账（失败显示「失败」）|
| `items.json` | 机读台账：每条 = 原文标题 / 目标语摘要 / 中文对照摘要 / 中文标题直译 / 来源地址 / 信源 / 立场 / 时间 / also[] / fallback；`sources` 每源 ok/count（失败 count=null）|
| `_preview/*.png` | 人工核验截图（`pnpm preview:news` 产出；脚本自清上一轮 PNG）|

### 版面口径

- **目标语 + 中文对照（完整）**：每条 = 目标语**原文标题**（不经模型，不加工）+ 目标语中性摘要（≤200 字符）+
  中文对照（≤80 字）+ 来源名 / 立场徽章 / 发布时间 / 原文链接 / 「另有 N 家报道」。
  中文对照口径（`displaySummaries()`，台账与页面共用）：优先中文摘要 `summaryZh`；中文摘要被机器闸拒时
  退回**中文标题直译 `titleZh`**（同样过数字对账）——**每条新闻必有一条中文对照**，门禁机检。
- **立场徽章**：`私营` / `公共` / `国营` / `流亡媒体` / `聚合源`——每条都标（客观性判据机检）。
- **留白**：目标语摘要不合格（数字对不上原文 / 信源视角 / 退化输出）→ 目标语摘要留空，只显示原文标题，中文对照仍由直译兜底。
- **失败是失败**：信源失败在页面台账里显示「失败（原因）」且台账 count=`null`，不是「0 条」。
- **空国家留白**：某国 24h 内无可用条目 → 印「本期无收录（最近 24 小时内…）」，不硬凑。
- **聚合源标注**：Google News 本地化 RSS 条目带「聚合跳转」徽章（链接是 Google 跳转地址）。
- **RTL**：ar/he 整版 `dir="rtl"`；语种属性（旗/方向/字体栈/中文名）一律现取 `languages/` 注册表。

## 12 语 × 前 5 国 × 信源（摘要；全表与淘汰清单见 references）

| 语种 | 国家（前 5，不足如实少列） | 信源（当地语种名） |
|---|---|---|
| en 英语 | 美国、英国、加拿大、澳大利亚、爱尔兰 | NYT / NPR / WaPo；Telegraph / Sky News；Global News / National Post；Google News AU（聚合）；RTÉ / Irish Times / TheJournal.ie |
| de 德语 | 德国、奥地利、瑞士、卢森堡、比利时 | Deutschlandfunk / Die Zeit / DW；Der Standard / Die Presse；Blick / 20 Minuten；Luxemburger Wort；Google News BE（聚合） |
| fr 法语 | 法国、加拿大、比利时、瑞士、科特迪瓦 | franceinfo / Le Figaro / BFM TV / 20 Minutes；Le Devoir / Noovo；La Libre；Google News CH（聚合）；Fraternité Matin / Abidjan.net / AIP |
| es 西语 | 墨西哥、西班牙、哥伦比亚、阿根廷、智利 | El Financiero / Excélsior；El Mundo / La Vanguardia / 20minutos；La Silla Vacía / Portafolio；La Nación / Infobae / TN；The Clinic / Radio U. de Chile / CIPER |
| ru 俄语 | 俄罗斯、白俄罗斯、哈萨克斯坦、吉尔吉斯斯坦、乌兹别克斯坦 | RBC / Kommersant / Lenta / Interfax / TASS(国营) / RIA(国营) / Meduza(流亡)；BelTA / Minsk-News / Sputnik BY；Total.kz / kt.kz / Sputnik KZ；24.kg / Kloop / Sputnik KG；Podrobno.uz / Daryo.uz / Vesti.uz / Gazeta.uz |
| el 希腊语 | 希腊、塞浦路斯（2 国） | Naftemporiki / ERT(公共) / Protothema / To Vima / Ta Nea / NewsIT / Documento；Philenews / SigmaLive / Dialogos / 24h |
| hi 印地语 | 印度（1 国） | अमर उजाला / पंजाब केसरी；Google News HI（聚合） |
| ar 阿拉伯语 | 埃及、沙特、阿联酋、卡塔尔、摩洛哥 | Google News EG/SA/AE/QA/MA（聚合）；عاجل(沙特)；هسبريس(摩洛哥) |
| he 希伯来语 | 以色列（1 国） | וואלה / ynet / N12；Google News HE（聚合） |
| ja 日语 | 日本（1 国） | NHK(公共) / 朝日新聞 / Yahoo!ニュース(聚合) / ITmedia |
| ko 韩语 | 韩国（1 国） | 연합뉴스 / 조선일보 / 경향신문 / 매일경제（朝鲜无独立信源，排除） |
| it 意大利语 | 意大利、圣马力诺、瑞士（3 国） | ANSA / la Repubblica / Il Sole 24 Ore；San Marino RTV(公共) / Libertas.sm；Google News CH-it（聚合） |

全部 103 个源均为 2026-12-21 在本机实测通过（HTTP 200 + 有效 feed + 最新条目在 2026-12）。
**未收录的候选**（403 / 超时 / 返回 HTML 不是 feed / 陈旧）与淘汰原因见 [references/sources-matrix.md](references/sources-matrix.md)。

## 客观性判据（确定性、可机检）

判据实现与反向验证都在 `scripts/objectivity.mjs` + `scripts/check_news.mjs`（vitest 在 `test/`）：

1. **选稿**：信源注册表 `sources.mjs` 是唯一事实源，每条带立场（`private/public/state/exile/aggregator`）；
   每语种每国的信源数在版面与台账可见。国营 / 流亡 / 聚合源一律标注，不冒充独立媒体。
2. **呈现**：摘要只述事实（谁/何时/何地/做了什么）。`metaPerspective()` 判「内容为…/报道聚焦…/本文…/
   This article…」这类载体视角，命中即退回原文标题（留白），不修补。
3. **数字可溯**：`grounded()` 要求摘要与中文对照里每个数字都在原文逐字出现，或带量级精确等值
   （`22 亿` == `$2.2B`、`150万亿` == `150兆`）；中文 `N 月` 允许对账到原文对应语种的月份名
   （décembre/diciembre/декабря/Δεκεμβρίου/diciembre/दिसंबर/ديسمبر/דצמבר/12月/12월/dicembre）；
   千分位空格（`1 000`）归一。量级写错仍被抓。判断失败 → 该段摘要清空（保守）。
4. **中文对照完整**：`displaySummaries()` 是台账与页面共用的唯一口径 = 合格 `summaryZh`，否则合格
   `titleZh`（中文标题直译，单独对账标题）；两者都没有 → 门禁红（首轮后还会对缺中文的条目跑一轮
   标题直译补全）。每条新闻必有一条中文对照。
5. **留痕**：失败信源 count=null 且页面显示「失败」；无时间戳条目丢弃并有 `droppedUndated` 计数；
   超 24h 窗条目不入台账。

门禁 `check_news.mjs` 15 项：台账可解析 / 页面齐全 / 总览索引每个语种页 / 条目恰好落一页一次 /
外链全在台账 / 计数与台账一致 / 无占位文本 / 失败信源显示失败且 count=null / 摘要长度上限 /
摘要口径（非退化非信源视角）/ 无 HTML 残留 / 24h 时间窗 / RTL 方向 / 立场逐条徽章 / 每条都有中文对照。

### 反向验证

`pnpm exec tsx skills/objective-news/scripts/check_news.mjs` — selftest：
先合成一棵**好树**必须 PASS，再逐个凿洞（删台账 / 删页 / 漏索引 / 伪造链接 / 条目错位 / 改计数 /
占位文本 / 失败写成 0 / 摘要超长 / 信源视角 / HTML 残留 / 超时间窗 / RTL 错 / 立场徽章缺失 /
缺中文对照）每个都必须 FAIL。

## 前置输入契约

| # | 必须明确 | 缺了会怎样 |
|---|---|---|
| 1 | **产物目录** `--out` | 默认 `examples/objective-news/<YYYY-MM-DD>`（UTC+8）。已存在且无 `--force` → 退出 2 |
| 2 | **时间窗** `--hours` | 默认 24（用户定义：只收最近 24 小时）。改窗是编辑决定，脚本不猜 |
| 3 | **语种范围** `--langs` | 默认全部 12 语；未知语种 → 退出 2 |
| 4 | **LLM 网关凭据** | 读仓库根 `.env`（缺省回落 `config/.env`）的 `LLM_FUYAO_BASE_URL` / `LLM_FUYAO_API_KEY`（环境变量优先）；缺了不报错，摘要留白只出原文标题（此时缺中文对照 → 门禁红，如实暴露） |

## 已知缺口（如实记录，不藏）

- **本机网络不可达的媒体未入表**：BBC / Guardian / tagesschau / Spiegel / Le Monde / El País / CBC /
  ABC(AU) / 読売 / 日経 / Al Jazeera 阿语 / Kathimerini / KBS / 韩民族 等在本机稳定超时或被拒（403/404）。
  这些站点在别的出口网络可能可用——重验后再入 `sources.mjs`。
- **Google News 本地化 RSS**（埃及/阿联酋/卡塔尔/沙特/摩洛哥、瑞士法/意、比利时德语区、澳大利亚、
  印地补充、希语补充）是聚合源：条目链接是 `news.google.com` 跳转地址，标题尾巴「 - 媒体名」已剥离；
  版面带「聚合跳转」徽章。能拿到本国独立媒体 feed 的国家优先用本土源。
- **部分国家只有单一性质的信源**：科特迪瓦（2 国营 + 1 私营）、沙特/摩洛哥（1 本土 + 聚合）、
  埃及/阿联酋/卡塔尔（只有聚合）。「每国 ≥2 家独立信源」在这些国家做不到，版面按实际标注，不硬凑。
- **多语种量级词不在 grounded 词表**：中文量级（万/亿/万亿）与英文量级（million/billion）已覆盖；
  印地语 लाख/करोड़、俄语 млрд/тыс 等未覆盖 → 含这类量级换算的摘要会被保守退回原文标题（中文对照退为中文标题直译）。
- **希伯来语 N12/Mako 的 feed 最近条目偏旧**（2026-12-13 实测），24h 窗内通常无条目；只作备选源。
- **本产品不产音频 / 视频**（用户 2026-12-21 决定：音频鸡肋，删除）。

## 边界

**本 skill 只出网页（HTML + items.json）**，不产视频、不产音频、不碰发布执行。

**不做 / 转交**：

- AI 行业日报 / 周报（中文版面、来源台账） → `ai-daily`
- 五大联赛足球周报（静态多页 PNG） → `league-weekly-report`
- 通用海报 / 单页排版 / 字体子集 → `one-page-poster`
- 实拍母版压字幕、实拍驱动配文视频 → `multilingual-video-poetry`
- 单卡片跟读成片（词级高亮） → `karaoke-video`
- 生成 BGM 床 / 定床位 → `bgm-bed`
- 发布词写作 → `publish-copy`
- 真的点发布、建合集 → `multilingual-video-publishing`
- 教学场景课件 → `lesson-scene`

## 代码归属

拥有模块：（无）

本 skill 是**纯说明书 + 脚本**（Node ESM 在 `scripts/` 里，配合 core 的 TS 模块以 tsx 运行），
不拥有任何 `packages/` 模块。RSS/Atom 解析消费 ownership.json 里 library 段登记的 feed 模块
（与 `ai-daily` 共用，ai-daily 的 fetch.mjs 同样改吃它）；语种属性读 languages/ 注册表；
浏览器探测走 platform resolver——均不另写第二份。
事实源见 `ownership.json`，由 @feuille/gate 的 vitest 门禁（`pnpm verify`）与本段双向机检。

## References

- [references/sources-matrix.md](references/sources-matrix.md) — 12 语 × 国家 × 信源全表（含 URL、立场、实测日期）+ 淘汰清单 + 口径说明
