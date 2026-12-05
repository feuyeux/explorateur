---
name: ai-daily
description: >
  Produce a newspaper-style daily briefing of the AI industry from 29 live
  sources: fetch OpenAI / Anthropic / Google / Meta / arXiv / HuggingFace /
  TechCrunch / The Verge / MIT Tech Review / The Decoder / Hacker News /
  量子位 / InfoQ 中文 / 雷峰网 and more, gate them for AI relevance, cluster the
  same story reported by several outlets into one entry, rewrite them into
  Chinese headlines plus one-sentence summaries with a numeric grounding check
  (every number must appear verbatim in the source, otherwise the entry falls
  back to the original headline), and lay it out as a front page plus six
  section pages. Every summary states what the news *is about* — the tool's
  own fetching perspective (「内容为…相关分享」「报道聚焦…」「本文介绍…」) is
  rejected by a deterministic gate, and an entry with no usable material is
  left blank rather than padded with filler. Use when the user wants an AI
  daily / AI news digest / 大模型日报 / AI 行业资讯快报 as printed newspaper
  pages or an HTML report; also produces an AI **weekly** edition
  (`--edition weekly --hours 168`) whose front page is synthesis — lead
  story, numbers, briefs, trends, per-section storylines — not a list of
  entries with a bar chart. Not for narrated video recaps (`multilingual-video-poetry`),
  not for football or other sports weeklies (`league-weekly-report`), not for
  general poster or one-page layout (`one-page-poster`), not for writing
  publish copy (`publish-copy`), not for actually posting (`multilingual-video-publishing`),
  and not for research-paper reading notes (`lesson-scene`).
---

# AI 日报

每天出一份**报纸版式的 AI 行业日报**：抓 29 家信源 → 相关性闸 → 分栏去重 → LLM 改写成中文 → 出报（头版导览 + 六版详情）。

版式照「米兰周报」那张参考图搭：**巨号衬线报头 + 黑色信息带 + 头版引言式大标题 + 翻页看点索引 + 底部三张数字卡**，内容换成 AI 领域。

## 一条线跑通

```bash
cd <项目根>/                       # 产物落这里，不是仓库根

# ① 出报（默认 48 小时窗口；LLM 改写走网关；门禁红即非零退出）
node <skill>/scripts/build_daily.mjs --force

# ② 截 PNG 预览（超长详情页可切片：--slice 1900）
pnpm exec tsx <skill>/scripts/preview.mjs \
    --dir examples/ai-daily/2026/12/01 --all --slice 1900
```

**默认落位**：`usine/examples/ai-daily/<日期>/`（内容产物，**不入库**——根 `.gitignore` 的 `examples/` 兜底）。**项目根不是仓库根**：产物落在项目目录里，不落在仓库根（AGENTS.md 的产物落位纪律）。

### 周报版（`--edition weekly`）

**周报不是「日报换个报头」。** 日报回答「今天发生了什么」，所以是条目流；周报回答「这一周到底发生了什么、意味着什么」，所以是**归纳**：头版 = 本周头条 3 段 + 本周数字 + 本周要闻 6 条 + 本周脉络 2 条；六个栏目版每版 2–3 条「本周主线」，每条是一段 100–140 字的综述，后面挂支撑报道的链接。**不画各版条目数柱状图，也不把几百条一句话铺成版面**——条目数不是信息（2026-12-05 首版就是 245 条清单 + 柱状图，用户的原话是「带不来任何的实际信息」）。

```bash
node <skill>/scripts/build_daily.mjs --hours 168 --edition weekly --force [--lead <原文链接>]
```

- **时间窗要显式给**：`--hours 168` 是「过去 7 天」。脚本不按版别自动改窗口——一周从哪一刻算起是编辑决定，不该由脚本猜。
- **选稿**：每版最多 14 条进候选池，按周尺度打分（覆盖家数 × 信源权重 × 72 小时半衰期）；成稿条数由归纳决定（实测 30–40 条），其余留在 `items.json`。版面同时印「收录 N 条 / 成稿 M 条」。
- **每一块归纳都过机器对账**：块里的每个数字必须在**它所引条目**的原文里逐字出现（复用 `curate.mjs` 的 `grounded()`），对不上就**丢这一块**——不修补、不改写；丢到一块不剩时，头条退回条目摘要、栏目版留白。
- **社区热度不进周报**：下载量、点赞、评论、star 命中即丢块，也不许进数字卡（热度只说明被点了多少下，不说明发生了什么）。
- **头条由编辑钉住**：`--lead <原文链接>`（链接不在本期台账里就退出 2）。自动打分算得出「哪条被转得最多」，算不出「哪条是这周的大事」。
- **门禁换成 `check_weekly.mjs`**：34 项（台账/页面/链接/引用/数字对账/信源视角/热度/数字卡/落版/台账与页面一致/主线覆盖 2/3 版/要闻 ≥3 条/脉络 ≥1 条/空版留白/计数/占位与弯引号/过滤留痕），自带 14 个凿洞的反向验证；`--edition weekly` 时自动跑。**归纳整层失败会判红**（2026-12-05 实测网关连丢 7 次调用，整期只剩一条摘要而当时的门禁全绿）。

产物：

| 文件 | 是什么 |
|---|---|
| `index.html` | 日报：头版导览（头条、翻页看点、三张数字卡）。周报：本周头条 3 段、本周数字、本周要闻、本周脉络、本版目录 |
| `p02-model.html` … `p07-policy.html` | 日报：各版条目详情。周报：每版 2–3 条主线（综述 + 支撑报道） |
| `items.json` | 机读台账：来源 / 时间 / 链接 / 改写结果 / 被过滤条目的留痕；周报另有 `weekly` 段（归纳结果与丢弃记录） |

## 每日执行的完整序列

这条产线**每天都跑**，所以顺序与核对点写死在这里，不靠记忆：

1. **出报**：`node scripts/build_daily.mjs --force`。日志要读三行——信源可达家数、相关性闸收录/过滤数、改写批次数。任一行异常先查那一层，不要直接看版面。
2. **门禁**：`build_daily.mjs` 末尾已经跑 `check_daily.mjs`，红即退出码 1。也可单独跑 `node scripts/check_daily.mjs`（反向验证自检）。
3. **单测**：`pnpm vitest run skills/ai-daily/test/`（判据自己也要被验）。
4. **预览**：`pnpm exec tsx scripts/preview.mjs --dir <产物目录> --all --slice 1900`。脚本会**先清掉上一轮的预览图**（只删自己产的 `.png` 与 `_*.html`）——留着旧切片，人眼核验时打开的可能是上一轮的版面。切片看内容、整页长图看整体节奏，两个都要看。
5. **人眼过一遍**（**不可跳过**）：打开 PNG 看头版 + 每个详情页。门禁只管「一致」，亲眼看负责「正确」——版面塌了、摘要答非所问、条目读起来像抓取日志、混进了与 AI 无关的新闻，只有看图才发现得了。

## 前置输入契约

| # | 必须明确 | 缺了会怎样 |
|---|---|---|
| 1 | **基准时间窗**（抓最近多少小时） | 默认 48 小时。36 小时太紧：MarkTechPost 的上一篇正好落在 30 小时前，会被整源漏掉 |
| 2 | **要不要 LLM 改写** | 不改写就出英文原题版（优雅降级，不报错）。中文日报必须改写 |
| 3 | **产物落哪** | 默认 `usine/examples/ai-daily/<日期>/`（周报版 `usine/examples/ai-weekly/<日期>/`）。**不许落在仓库根**（`build/` 会长在根上，门禁按目录名判定，不看 .gitignore） |
| 4 | **网关凭据** | 只读 `config/.env` 的 `LLM_FUYAO_BASE_URL` / `LLM_FUYAO_API_KEY`（环境变量优先）。缺了 → 整批退回英文原题，**不报错** |
| 5 | **摘要口径** | 「这条新闻讲了什么」。信源视角的元描述一律不许上版（见下节），本 skill 不提供开关——这不是风格偏好，是产品定义 |

第 1 项由 `--hours` 给；第 2 项由 `--no-llm` 关；第 3 项由 `--out` 给；版别由 `--edition daily|weekly` 给（默认 `daily`）；头条由 `--lead <原文链接>` 钉住（不给则按打分自动选）。

## 摘要口径：页面写的是资讯本身

**这是本 skill 的产品定义，不是可调参数。** 页面上的摘要必须回答「**这条新闻讲了什么**」，不能回答「**这篇文章/这个内容/这个分享是什么**」。

反面样本（2026-12-01 实测，全部已在上线前被拦下）：

- 「内容为腾讯云数据库 DBTalk 相关分享。」——信源 RSS description 的原句，是**抓取动作的自我描述**
- 「报道聚焦Google AI编程用户因封号与涨价问题产生的不满。」
- 「内容围绕单个 Claude Code 会话扩展为智能体团队。」
- 「Show HN 项目每月提供 100 个新鲜对抗测试，当前 1 分 0 评论。」——分数/评论数是站点热度指标，不是正文

正面样本：

- 「Anthropic 工程师 Steve Weis 在 X 发布"Cryptography Incident Review Group"并链接网站……」
- 「Shopify创始人认为，不应再给老系统打补丁，AI将在一年内重写全球线上软件。」

### 三个根因，三道防线

| 根因 | 防线 | 落点 |
|---|---|---|
| **素材本身就是容器句**（InfoQ 的 description 就是「内容为 XXX 相关分享」） | 素材入 prompt 前先过 `usableMaterial()`，容器句按空素材处理 | `scripts/content.mjs` |
| **模型照抄容器框架** | prompt 明令禁止 + 输出侧独立机器闸，命中即整条退回原题 | `scripts/curate.mjs` |
| **素材为空时模型只能硬编** | `degenerate()` 识别退化摘要，丢弃摘要保留标题 | `scripts/content.mjs` |

**判定必须是确定性的**（`metaPerspective()` 是正则，不是模型）：摘要口径要「今天这样判、明天还这样判」。交给模型判 = 版面每天松紧不一样，读者没法建立信任。

判据的**主语口径**：抓的是「主语是载体（文章/内容/报道/分享/本文/这篇）」的句子。**不抓**主语是公司/产品/事件的句子（「OpenAI 介绍了新模型」「论文讨论了稀疏注意力」）——那是正经摘要，误杀就是门禁变红、产线停摆。**反向验证里专门有一条「不该误报」盯着这个。**

### 兜底的正确姿势是留白

摘要不合格时**留白**（该条只显示标题 + 原文链接），不拿容器句凑数。详情页里一条没有摘要，读起来是「这条我们只有标题」——那是事实；「内容为 XXX 相关分享」读起来是「这条我们说了句废话」——那是噪声。

`displaySummary()` 是**台账与页面共用的**唯一口径（`build_daily.mjs` 与 `render.mjs` 调同一个函数）：台账说一套、页面显示另一套，下游加工就废了。

## 六条不可绕过的纪律

1. **失败不是 0 条。** 单源抓取失败照常出报，台账写「失败：原因」、页面显示为**失败**，数字卡按实际可达家数算。失败是 `null` 不是 `0`——读者以为「今天没有」和实际「今天没抓到」是两件事。同理，被相关性闸过滤的条目是**过滤**不是「不存在」，必须留痕。
2. **模型只许改措辞，不许改事实。** LLM 负责把英文标题压成中文标题 + 一句话摘要；**它输出的每个数字都必须在原文里找到**，对不上就整条退回原题（标 `未改写：ungrounded:…`），不修补、不改口。判据在 `curate.mjs` 的 `grounded()`。
   - 判据认三类**精确等值**：① 数字串逐字符出现（去千分位）；② 中英量级等价（中文「22 亿」= 英文「$2.2B」=「$30 million」对应「3000 万」）；③ 月份名等价（原文 December = 中文「12 月」，且只认紧跟「月」字的数字）。
   - **量级写错必须仍然被抓**（原文 177-Billion 说成「177 亿」是差 10 倍的事实错误）——所以带量级的数字**只按值判**，不吃「裸数字在原文里出现过」的放行。
   - 三条都是**精确等值**，不做近似、不做四舍五入。
3. **摘要必须是资讯本身。** 见上节。信源视角一律退回，不修补。
   - **版面不印社区热度**：HN 的「11 分 2 评论」不进元信息行——那是社区互动数据，不是「这条新闻讲了什么」。分数仍留在台账（`items.json` 的 `meta`）供下游用，只是不印在版面上。门禁有一条盯着这个。
4. **数字不许臆造。** 头版右栏那张图是脚本按真实条目算出来的 SVG（各版面条目数），不是 AI 生图——可复现、可 diff、数字有出处。
5. **相关性闸要留痕。** 泛科技源（雷峰网 / InfoQ / HN 首页 / MIT TR…）今天会送来车展、电池、基因、谜题日历这类与 AI 无关的稿子。静默丢弃 = 读者以为「今天没有这类新闻」，实际是「我们判它不相关」——两回事。
6. **门禁只管「一致」，人眼管「正确」。** 交付前必须亲自打开 PNG 看一遍。

## 相关性闸（泛科技源要过 AI 词表）

**抓回来的是「互联网今天更新了什么」，不是「AI 今天更新了什么」。** 2026-12-01 实测：224 条里 **71 条跟 AI 无关**——雷峰网的「广州车展 / 广汽电池 3.0」、HN 首页的「红发与麻醉耐受基因」「逻辑谜题日历」、InfoQ 的「Rust 版本号迈入三位数」。不设这道闸，三成版面会被泛科技新闻挤掉。

两档判定（`sources.mjs` 的 `focus`）：

- `focus: 'ai'`——这家本身就是 AI 专题（官方博客 / arXiv / TechCrunch AI / 量子位…），**默认收录**，只过滤明确的垃圾（OpenRouter 的 `~` 路由别名、GitHub 的 SEO 农场仓库）。
- `focus: 'general'`——泛科技媒体（雷峰网 / InfoQ / HN 首页 / MIT TR…），**必须命中 AI 词表**才收。

### 词表按词边界命中，不是子串

**单个 ASCII 词按词元前缀，中文词按子串。** 子串匹配会造出假阳性——词表里有 `ai`，而「n**ai**onwide」含 "ai"：实测「Cause of FAA systems failure that grounded flights nationwide identified」（全美航班停飞的系统故障，与 AI 毫无关系）因此被收进版面。这是人眼核验抓到的，跟分栏层早踩过的「act 命中 fact」是同一类错误。

- 单个 ASCII 词：词元以该词开头、且余下部分是空 / `s` / 数字开头才算命中 → 收 `AI` / `AI4S` / `agents`，不收 `nationwide` / `said` / `email` / `detail`。
- 含空格/点/连字符的词（`artificial intelligence` / `gpt-oss`）：两端词边界 + 尾部可选复数。
- 中文词：仍走子串（中文没有词边界可用，且词表里的中文词都足够长）。

收紧之后另加两条补充判据，免得误杀真 AI 新闻：**中文模型复合词正则**（「旗舰模型」「训练模型」这类带 AI 修饰语的复合词；单字「模型」太泛——气象模型、经济模型都会命中）与**官方 AI 厂商域名**（HN 首页会用极简标题转述官方公告，「People must remain in control of the future」标题里一个 AI 词都没有，但它挂在 `openai.com` 下）。域名口径只认明确的厂商域名，**不认 `.ai` 后缀**。细则见 [references/content-rules.md](references/content-rules.md)。

## 每源的时间窗为什么不一样

**时间窗是口径，不是补丁。** 各源更新节奏差一个数量级，用同一个窗去套，结果就是「有信源但抓不到」——而这跟「今天真的没有」在产物里长得一样，那不行。

- **全局 48 小时**（两天）。36 小时太紧：MarkTechPost 的上一篇正好落在 30 小时前，会被整源漏掉。
- **`windowHours` 只给「日期系统性滞后」的源**：arXiv 公布延迟一天（须按 `lastUpdatedDate` 排序，`submittedDate` 落后一天）→ 72 小时；HF Daily Papers 带的是论文自身发表日 → 168 小时。
- **低频源不给宽窗**：NVIDIA / Apple ML / DeepMind / SemiAnalysis 一周更一篇，这是事实。它们某期为 0 条是**诚实**的。
- **`maxItems` 是编辑配额**：arXiv 一天上百篇，全收的话「论文研究」一版吃掉整份日报，故每源限取 12 条。

## 已知缺口（如实记录，不藏）

- **SemiAnalysis 的 feed 自 2025-09-16 起未更新**——这家是「算力基建」栏的重量级信源，现状是**结构性缺席**，不是今天没发文。
- **NVIDIA / Apple ML / Google DeepMind** 一周更一篇，48 小时窗内经常为 0。属正常节奏。
- **InfoQ 中国的 RSS 不含正文**——description 里只有「点击查看原文」的导流链接（双重转义的 HTML）。这家条目**天然没有摘要**，本 skill 如实留白，不拿容器句凑数。
- **Show HN / HN 首页的 API 不返回正文**——只有标题。这类条目要么靠标题概括，要么留白。

## 验收判据

`scripts/check_daily.mjs` 读**盘上的 HTML**（不是内存里的对象）逐条判定：

1. 台账在位且可解析（**缺输入 = 判死**，不是「没数据就跳过」）
2. 头版与每个详情页都在
3. 头版索引到每个详情页
4. 每条条目**恰好**在一个详情页出现（不漏、不重）
5. 页面上每个外链**都在台账里**（模型编 URL 的机器闸）
6. 头版三张数字卡 = 台账真实计数
7. 全站无占位文本
8. 失败信源显示为「失败」，计数为 `null`
9. **摘要在长度上限内**（中文 120 字 / 英文 240 字符）——详情页贴摘要，不贴全文
10. **被过滤的条目未出现在任何页面**
11. **文本块无 HTML 源码残留、无全角弯引号**
12. **摘要是资讯本身**（无信源视角的元描述）+ **头版导语无信源视角**
13. **版面不印社区热度**（元信息行里没有「N 分 N 评论」这类社区互动数据）

第 9–11 条是 2026-12-01 人工核验后补的：那一版门禁全绿，但人眼看到的是三类硬伤——中文源把整篇正文当摘要贴进版面、InfoQ 的双重转义 HTML 露在摘要里、英文专名里的 `’` 被中文衬线字体渲染成全角（`Anthropic’ s`）。第 12 条是同日第二轮核验补的：版面里混进了「内容为 XXX 相关分享」这类抓取视角的摘要。第 13 条是同日第三轮补的：摘要干净了，但元信息行里还挂着「HN 1 分 0 评论」——社区热度不是新闻内容。**门禁原来管「一致」，管不了「对」**——这三批是把「对」也变成机器可判的部分。

### 反向验证

`node scripts/check_daily.mjs` — 20 条断言：

- **第一条是好数据放行**（纪律：坏数据测试只能证明「能抓到坏」，证明不了「没把好的也一起抓了」）。
- 随后**十七个凿洞逐个必须被抓**：台账缺失 / 详情页缺失 / 台账外链接 / 条目被删 / 同一条落进两个版 / 数字卡被改 / 占位文本 / 失败信源写成 0 条 / 头版漏索引 / 摘要超长 / 弯引号残留 / 被过滤条目泄漏 / 摘要写成信源视角 / 摘要写成抓取元信息 / 摘要写成议程描述 / 头版导语写成信源视角 / 元信息行印社区热度。
- 最后**两条是「不该误报」**：条目没有摘要段时门禁必须仍然全绿；**正经摘要（主语是公司/产品/事件）不得被判成信源视角**——判据误杀好数据 = 门禁变红 = 产线停摆。

## 边界

**本 skill 只出日报版面（7 个 HTML + 台账）**，不碰发布执行、不碰视频。

**不做 / 转交**：

- 通用海报 / 单页排版 / 字体子集 → `one-page-poster`
- 实拍母版压字幕、配文视频 → `multilingual-video-poetry`
- 赛事解说视频 → `multilingual-video-poetry`（周报线已退役）
- 五大联赛周报（足球） → `league-weekly-report`
- 发布词写作 → `publish-copy`
- 真的点发布、建合集 → `multilingual-video-publishing`
- 课件 / 论文精读笔记 → `lesson-scene`
- 生成 BGM 床 / 定床位 → `bgm-bed`（日报是静态版面，无音轨）

## 代码归属

拥有模块：（无）

本 skill 是**纯说明书 + 脚本**：信源注册表、抓取解析、相关性闸、分栏聚类、改写、渲染与判据机检都在本目录的 `scripts/` 里（Node ESM），**不拥有任何 `packages/` 模块**。渲染能力（浏览器路径解析）走 `@feuille/core` 的 platform resolver，**不另写一份**。事实源见 `usine/ownership.json`，由 @feuille/gate 的 vitest 门禁（`pnpm verify`）与本段双向机检。

## References

- [references/sources.md](references/sources.md) — 29 家信源矩阵：栏目、权重、相关性档位、时间窗覆盖、抓取坑
- [references/content-rules.md](references/content-rules.md) — 摘要口径判定细则（信源视角规则表 + 正反样本）+ 相关性词表口径
