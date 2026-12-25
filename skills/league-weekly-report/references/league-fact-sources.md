
⚠️ 本节记的是**已退役视频线**（`match-recap-video`，见 SKILL.md「视频线已退役」）当年验证出来的检索策略，留下来是给下游视频/发布类 skill 参考；`find_master.py` 本身不在这个 skill 的 `scripts/` 里，**本 skill 不执行这一步**。`assets/leagues.json` 的 `highlights` 字段（`strategy` / `official_channels`）就是这份策略的落点。


**这份文档回答两个问题**：① 某联赛的**比赛**官方站能给什么、不能给什么；② 某联赛的**积分榜**官方站能给什么、不能给什么。结论不是「都能」，是**分层的**——照抄意甲的做法去做法甲会翻车。

实测日期：**比赛面 2026-11-02 / 积分榜面 2026-12-01**（2026-27 赛季进行中）。抓取方式：比赛面 `firecrawl scrape`（四个联赛页面都是 JS 渲染的，直连只能拿到壳）；**积分榜面按站点分**——四个联赛用 firecrawl，维基用直连（见 §0.2）。机检夹具在 `assets/fixtures/pages/` 与 `assets/fixtures/standings/`。

---

## 0.1 一句话结论（比赛面）

| 联赛 | 比赛页 URL 模式 | 事件流形态 | VAR | 母版从哪来 | 可用性 |
|---|---|---|---|---|---|
| **西甲** | `laliga.com/{lang}/match/temporada-{赛季}-{赛事}-{主}-{客}-{id}` | `structured` | ✅ 明列 | 官方频道里找 | ★★★★★ |
| **英超** | `premierleague.com/en/match/{id}/{主}-vs-{客}` | `commentary`（事件在 `/commentary`，需滚动） | ❌ | 比赛页内嵌 | ★★★★☆ |
| **德甲** | `bundesliga.com/en/bundesliga/matchday/{赛季}/{轮}/{主}-vs-{客}/liveticker` | `structured_liveticker` | ❌ | liveticker 页内 / 官方频道 | ★★★★☆ |
| **法甲** | `ligue1.com/.../match_{id}` + **psg.fr 比赛页** | `commentary`（psg.fr） | ✅ psg.fr 明列 | Ligue 1 / PSG 官方频道 | ★★★★☆（阵容仍弱） |

**事件流形态**是这份矩阵里最要紧的一列：

- `structured` —— 逐分钟结构化，一行一分钟 + 一行事件句（`Goal!` / `Substitution,` /`is shown the yellow card` / `VAR Decision:`）。**解析器能直接吃。**
- `commentary` —— 逐分钟文字直播：事件句 + 分钟行。页面可能是虚拟列表（英超要滚动）或分月赛程（巴黎要按月抓）。进球/换人/牌/VAR 都能从正文读出来。
- `structured_liveticker` —— liveticker 里进球是 `## GOAL!` 块（分钟 + 射手 + 比分 +Assist），换人是 `#### Substitution`，牌是黄/红牌图标；`#### 编辑标题` 只是叙述素材。
- `prose` —— overview 页只有叙述稿与内嵌集锦；逐分钟事件在另一个标签页。
- `narrative` —— 标题是**编辑文案**，没有结构化字段（旧结论；德甲已升级）。
- `none` —— 事件藏在图标图例后面，抓下来的 markdown 里**没有可用事件流**。

## 0.2 一句话结论（积分榜面）

**四个官方源 + 一个降级源，五种页面形态**——`scripts/standings.py` 的解析器按形态分派，不许套同一套。

| 联赛 | URL | 形态 | 官方？ | 坑 |
|---|---|---|---|---|
| 英超 | `premierleague.com/en/tables/premier-league/{season_arg}` | markdown 表 | ✅ | 队名列是「徽章 alt + 简称 + 全名」三段拼接（`LiverpoolLiverpool`）；Pos 列带 `<br>` 与 aria 文本 |
| 德甲 | `bundesliga.com/en/bundesliga/table` | markdown 表 | ✅ | 胜平负挤一列（`7-3-1`）、进失球挤一列（`18:9`） |
| 意甲 | `en.legaseriea.it/serie-a/standings` | markdown 表 | ✅ | POS 与 CLUB 挤在同一列；**路径必须带 `/serie-a`**（根路径 404） |
| 西甲 | `laliga.com/en-GB/laliga-easports/standing` | **扁平序列** | ✅ | 不是 markdown 表：表头与每个值各占一行；**路径是 `/standing` 单数**（复数与 `/classification` 均 404） |
| 法甲 | `en.wikipedia.org/wiki/2026–27_Ligue_1` | HTML 表 | ⚠️ **降级** | 官方站 `ligue1.com` 的表格页实抓只返回俱乐部 logo 列表、**没有表格数据**；维基是静态页，**必须直连抓 HTML**（firecrawl 对它只抓回导航壳：实测 205 行、零表格行） |

**五条跨联赛的硬规矩**：

1. **URL 里的占位符必须填掉**。填不掉就是抓了一个不存在的页面，而那个页面往往返回 200 + 一个没有表格的壳——错误信息会指向「页面结构变了」，而真相是 URL 错了（实踩：`{season_arg}` 没填，抓 `.../tables/premier-league/{season_arg}`）。
2. **抓取要重试，而且闸门是「解析结果」不是「内容长度」**。firecrawl 偶尔返回渲染未完成的半截页面（退出码 0、文件在、没有表）。⚠️ **长度分不出来**：意甲那页只带导航就有 11.7 KB，表格渲染出来也是 11.7 KB——所以「> 2000 字节就算抓到了」是错的闸门。闸门必须是**语义**的：解析出行且**行合格**（名次连续 1..N、队名不是裸数字、场次 > 0）才算抓到。⚠️ **「出了行」也不等于「行是对的」**：串位出来的垃圾行也全是整数——不校验就是把垃圾印出去。
3. **一个页面上可能有多张表**。西甲那一页除了西甲总表还有主场积分榜，图例与第二张表头会多出 15 个值，把扁平序列的步长整体错位，后面的队名全变成裸数字。**只留名次从 1 连续递增的那一段**。
4. **降级要显式**。法甲走维基，产物里必须写 `degraded: true` + `degraded_reason` + `source_kind: "fallback"`，版面要标「降级源」。**不许把维基的数当官方数印出去。**
5. **赛程面取并集后必须按队过滤**。有些联赛的赛程 URL 是**整联赛**的结果面（西甲的 `laliga-easports/results` 就是），把两个面的候选并起来时，里面混着别队的比赛。不过滤就把「别队的比赛」当成本队本周赛程印出去——**版面直接写错事实**（2026-12-01 实踩：巴萨页渲出「Real Sociedad — Sevilla FC 2-4」）。另外**主客缺一方的候选要剔掉**：那种是版式只捞到一半，渲出来是「某某 — 空」，比分的归属挂不上人。还有**同一场从两个面各拿到一次要去重**——不去重，「本周已完赛 N 场」会把同一场数两遍（巴萨那周报 3 场、巴黎报 5 场，实际各只有 2 场）。归并键用「日期 + 我方主客」，**不用队名**——同一个对手在不同源上写法不同（`Roma` / `AS Roma`）。

---

## 1. 西甲（LaLiga EA SPORTS）—— 最好用的一家

### URL 模式

```
比赛页   https://www.laliga.com/en-GB/match/temporada-2026-2027-laliga-ea-sports-fc-barcelona-deportivo-alaves-11
俱乐部   https://www.laliga.com/en-GB/clubs/fc-barcelona
下一场   https://www.laliga.com/en-GB/clubs/fc-barcelona/next-matches
```

主客 slug 用 `-` **直接相连**，没有 `vs` 分隔符；赛事段用官方小写名（`laliga-ea-sports`、UCL 用 `ucl`）。

> ⚠️ `/clubs/{slug}/matches` 子路径**实抓是 404**，别写进脚本当入口。用俱乐部主页或
> `/next-matches`。

### 比赛页给什么

头部是**位置结构**（不是关键词结构）——按位置读：

```
Full Time
Raphinha 8' 41' … Mariano 84'      ← 射手行
SAT 31.10.2026                      ← 日期
16:00 h                             ← 开球
Spotify Camp Nou                   ← 球场
53,523 \*                          ← 上座
Adrián Cordero Vega …                ← 裁判组（主裁 + 助理 + VAR）
Matchday 11                         ← 轮次
FC Barcelona / 4-3-3                ← 阵型
Trainers → Hansi Flick, Sanchez Flores
Starters / Substitutes              ← 首发 / 替补（号码 + 名字）
```

事件流逐分钟一行：

```
84'
Goal! Barcelona 6, Alaves 1. Mariano Díaz (Alaves) right footed shot …
82'
Substitution, Barcelona. Gerard Martín replaces Frenkie de Jong.
64'
VAR Decision: Goal Barcelona 5-0 Alaves (Lamine Yamal).
64'
Goal! Barcelona 5, Alaves 0. … Goal awarded following VAR Review.
60'
Pablo Ibáñez (Alaves) is shown the yellow card.
```

**四个事件轴（进球 / 换人 / 牌 / VAR）全部齐**，且 VAR 是**独立事件行**——这正是意甲工作流要的东西。

### 两个必须注意的坑

1. **事件流是倒序的**（84' → 8'）。按文档顺序取最后一个进球会拿到 1-0 而不是 6-1。必须**按分钟取最大**。
2. **比分不在头部**：头部只给射手行。比分要从**分钟最大的进球事件**的 `Goal! Barcelona 6, Alaves 1.` 里反解。

### 赛程面：两个都是管道表格

```
俱乐部   https://www.laliga.com/en-GB/clubs/fc-barcelona/results
联赛总表 https://www.laliga.com/en-GB/laliga-easports/results
```

一行一场，列是管道分隔：

```
| SAT 31.10.2026 | 16:00 | [FC Barcelona](…)<br>6<br>\- <br>1<br>[Deportivo Alavés](…) | LALIGA EA SPORTS | - | [比赛页](…) |
```

三个坑，都实测踩过：

1. **两种拼法别混**：路径用 `laliga-easports`（easports 连写），**比赛 URL 里用 `laliga-ea-sports`**（带连字符）。写错会 404。
2. **俱乐部 /results 页可能不含最新一轮**：实抓巴萨俱乐部页最新只到 10-25（对皇马），而 10-31 对阿拉维斯那场只在联赛总表里。所以**两个面都要跑，取并集**再定最新。
3. **两个面的列含义不同**：俱乐部页那一列是**赛事名**，联赛总表那一列是 **主裁姓名**。认不出赛事就留空——填成假值会把正确的候选筛掉（这正是 `--scope league` 会误杀总表里巴萨那场的原因）。
4. **总表那一面列的是整联赛的比赛**：两个面的候选并起来之后**必须按队过滤**，别队的比赛不许进本队的本周赛程（见开头第 4 条硬规矩）。

### 母版

比赛页**不内嵌**集锦视频 URL（只有图片 + 官方频道入口）。母版要去 `https://www.youtube.com/user/laliga` 按队名 + 比分找。

---

## 2. 英超（Premier League）—— 母版最省事，事件要换标签页

### URL 模式

```
赛季赛程 https://www.premierleague.com/en/matches/premier-league/2026-27
俱乐部   https://www.premierleague.com/en/clubs/14/matches      （club id 是数字）
比赛页   https://www.premierleague.com/en/match/2645281/liverpool-vs-arsenal/overview
标签页   /overview /highlights /lineups /stats /commentary /info
```

`match_id` 是数字，赛程页与比赛页共用。slug 用 `-` 连接，主客之间固定 `vs`。

### 比赛页给什么

- **比分**藏在图片 alt 里：`LIV 0-1 ARS`（不是独立的 `0-1` 行）；
- **日期与球场连在同一行**：`Sun 01 NovAnfield`；下一行是主裁（`Andy Madley`）；
- **官方集锦直接内嵌**：`https://www.youtube.com/watch?v=…`（英超官方频道）——overview 一步拿到母版；
- overview 页只有叙述稿 + 集锦；**逐分钟事件在 `/commentary`**。

### `/commentary` 的抓法与版式

`/commentary` 是**虚拟列表**：firecrawl 不滚动只能抓到末尾几条，必须 `--actions` 先 wait 再 scroll 两次（`resolve_match.py` 已内置）。抓到后的版式是：

```
- 16'

### Goal

Liverpool 0 - 1 Arsenal
…
Goal! Liverpool 0, Arsenal 1. Kai Havertz (Arsenal) left footed shot … Assisted by Declan Rice.

- 15'

Attempt missed. Declan Rice (Arsenal) …
```

两个方向都可能出现：**普通解说句的分钟行在事件后面**；带 `### Goal` /`### Substitution` / `### Yellow Card` 标题的块，**分钟行在事件前面**。解析器按「块里有没有 `###` 标题」判归属，不能一律按前或按后。

实测（2026-11-02，Liverpool 0-1 Arsenal）：16' Havertz（助攻 Rice）、9 次换人、8 张牌全部取出。VAR 仍不单列，正文里的 VAR 句只能当线索。

### 赛程面的选择

- **赛季页**（`/en/matches/premier-league/2026-27`）带日期 + `FT` + 比分 → 主面。日期有相对写法（`Yesterday` / `Today`），解析器按 asof 换算；
- **俱乐部页**（`/en/clubs/14/matches`）的结果行**没有日期**（只有 `MW 9`），往回找 80 行会串到上面赛程的 `Sun 08 Nov`。解析器对俱乐部页只看紧邻 8 行，找不到就留空——它的作用只是发现 URL，不负责定序。

### VAR

英超官方页**不单独列 VAR 判决**。判罚要读 `/commentary` 全文，不要从赛果反推。

---

## 3. 德甲（Bundesliga）—— 赛程面最省事，进球是结构化块

### URL 模式

```
俱乐部   https://www.bundesliga.com/en/bundesliga/clubs/borussia-dortmund/matches
全赛程   https://www.bundesliga.com/en/bundesliga/matchday/2026-2027/borussia-dortmund
比赛页   https://www.bundesliga.com/en/bundesliga/matchday/2026-2027/8/fc-bayern-muenchen-vs-borussia-dortmund/liveticker
```

`matchday` 是**轮次数字**（8），不是比赛 id。俱乐部 id 形如 `DFL-CLU-000007`。

### 赛程面给什么（德甲最省事的一处）

俱乐部页的「Fixtures & Results」块直接给出**日期 + 比分 + 轮次 + 比赛页链接**：

```
Saturday 31 October
FC Bayern München   2 - 2   Borussia Dortmund
[Highlights Matchday 8: …]
```

### 事件流：进球/换人/牌都有结构化节点

**旧结论「进球分钟抓不到」是错的。** liveticker 的编辑标题（「Dortmund level!」）确实只是叙述，但同一条目下面跟着结构化进球块：

```
89'

### [Fabio Silva](…/player/fabio-silva)

## GOAL!

2:2

Assist: [K. Karetsas](…)
```

换人是 `#### Substitution` + 球员头像/文字链接（in / out），牌是 `![yellowCard]` / `![redCard]` 图标 + 球员链接。`#### 编辑标题` 保留为 `editorial` 事件，写画面轴时可用，但**不要拿它当进球分钟的事实源**。

实测（2026-11-02，Bayern 2-2 Dortmund）：4 个进球全部取出（38' Laimer、60' Guirassy、66' Upamecano、89' F. Silva），8 次换人、3 张牌；比分从终场标题 `Full time: Bayern 2-2 Dortmund` 还原，球场 Allianz Arena、主裁 Tobias Stieler 也可读。集锦在 liveticker 页内是 JWPlayer（poster 形如 `assets.bundesliga.com/video/jw/peGVWUsv.jpg`），YouTube 上另有官方频道版。

VAR 仍不单列；正文里提到 VAR 的句子（「VAR spotted a foul」）只能当线索。

### 母版：官方 highlights 可能带采访

2026-11-02 实跑（Bayern 2-2 Dortmund）：BVB 官方 highlights 原片 362.94s，前 162s 是集锦本体，之后是球员采访（视频描述里有「I'm glad I was able to help」）。**先确认哪一段是集锦**，用比分牌最后一次可读 + 场景切点判断，再裁掉采访；否则窗口表会排到采访画面上。

---

## 4. 法甲（Ligue 1 McDonald's）—— ligue1.com 不行，psg.fr 行

### 两套 URL，各管一段

```
ligue1.com（阵容/阵型面）
  俱乐部   https://ligue1.com/en/club-sheet/l1_championship_club_2026_13
  赛程     https://ligue1.com/en/club-sheet/l1_championship_club_2026_13/calendar
  比赛页   https://ligue1.com/en/match-sheet/l1_championship_match_73421
  标签页   /summary /formations /stats /highlights

psg.fr（发现面 + 事件面）
  月度赛程 https://www.psg.fr/en/mens-football/fixtures?period=Oct
  比赛页   https://www.psg.fr/en/matches/mens-football/20262027/le-havre-vs-paris-2026-10-30
```

- `club_id` 与**赛季**绑定在 ligue1.com 的 URL 里：`l1_championship_club_2026_13`= 26/27 赛季的巴黎；⚠️ **`club_id 90` 是巴黎 FC（升班马）**，不是巴黎圣日耳曼；
- psg.fr 的 URL 带**真实日期**（`...-2026-10-30`），比赛页标题也写 `Friday 30 October 2026`。

### ligue1.com 仍然不给的两样东西

| 面 | 给什么 | 缺什么 |
|---|---|---|
| 俱乐部页「Calendar」段 | 只有**未赛场次**（`L1 - GW.10 - Friday 6`） | 已赛场次没有日期 |
| 俱乐部页「Recent results」段 | 5 个比分（`1 - 2`、`3 - 1` …） | **不带日期**，没有排序键 |
| 比赛页 `/summary` | `17 May 2026 - D.34` | 这是**该轮名义日期**，不是开球日 |
| 比赛页 `/summary` | 阵容 / 阵型 / 数据 / 积分 | **进球时间线不在**（事件藏在图标图例后） |

所以 `resolve_match.py` **不拿 ligue1.com 定「最新」**；它只把 ligue1.com 当阵容面。

### psg.fr 给的两样关键数据

**(1) 月度赛程页 = 发现面。** 每场一块：

```
## Le Havre AC vs Paris Saint-Germain - 30 October 2026 - 19:00
[…]（比赛页链接，带日期）
L1
Matchweek 9
![Le Havre logo](…)Le Havre1
![Paris logo](…)Paris5
FRIDAY OCTOBER 30 202619:00
Stade CMA CGM Océane
```

日期、赛事码（L1 / UCL / CDF…）、比分、球场、比赛页链接都在。赛程按**月**分片，`resolve_match.py` 自动抓当前月 + 前两个月，取并集后按日期定序。

**(2) 比赛页 = 事件面。** 有完整逐分钟文字直播（Opta 式）：

```
69'

Goal! Le Havre 1, Paris Saint Germain 5. Achraf Hakimi (Paris Saint Germain) with an attempt …

55'

VAR Decision: Goal Le Havre 1-2 Paris Saint Germain (Achraf Hakimi).

87'

Substitution, Paris Saint Germain. David Boly replaces Achraf Hakimi.
```

进球（射手/助攻/赛后比分）、换人、VAR 判决都能读；主裁形如 `Ref:FrançoisLetexier`（页面把空格压掉，解析器在驼峰处补空格）。**唯一缺口是阵容**：psg.fr 比赛页只有「Lineups are announced…」占位，没有首发/替补/阵型——这仍要回 ligue1.com 的 match-sheet。

### 控件顺序仍然不可信

巴黎的 ligue1.com 俱乐部页上：轮播区首位是 `HAC vs. PSG`；「Recent results」首个比分是 `1 - 2`；「Match summaries」最新视频是 `PSG vs. OL (2 - 0)`。**三个控件互相指不到同一场。** psg.fr 的月度赛程页解决了排序键问题，但「按日期定序」这条纪律不变：没有日期的候选不参与评选。

### 巴黎怎么办（现行流程）

1. `python3 scripts/resolve_match.py psg` —— 自动抓 psg.fr 当前月 + 前两个月，出 fact pack（含 `key_events`、比赛页 URL、日期、比分）；
2. 阵容/阵型另取 `ligue1.com` match-sheet（fact pack 的 `lineups_note` 会提醒）；
3. 母版用 `find_master.py` 在 **Ligue 1 McDonald's 官方频道（@Ligue1）** 找，标题形如「LE HAVRE AC - PARIS SAINT-GERMAIN (1-5) | Week 9」；PSG 官方频道（@PSG）多为片段；
4. 手动指定比赛页仍可用 `--match-url` 兜底。

---

## 5. 「当前赛季最新一场」本身有歧义

口径不同，答案就不同：

| 口径 | 巴萨 | 利物浦 | 多特 | 巴黎 |
|---|---|---|---|---|
| 只看联赛 | 6-1 阿拉维斯（10-31，第 11 轮） | 0-1 阿森纳（11-01，第 9 轮） | 2-2 拜仁（10-31，第 8 轮） | 1-5 勒阿弗尔（10-30，第 9 轮） |
| 含杯赛 / 欧战 | 同上 | 联赛杯 1-1 切尔西（点球 6-5，10-28） | 德国杯 3-2 云达不来梅（10-27） | 欧冠 D.3 4-2 巴萨（10-20）；下一场 11-03 对比利亚雷亚尔 |

**这不是细节，是解说叙事的分岔**：利物浦的「最新一场」若是联赛杯点球大战，解说轴是点球；若是联赛，则是 0-1 主场负。`resolve_match.py --scope league|all` 把这个选择显式化，不替你猜。

---

## 6. 新增一支球队要做什么

1. `assets/leagues.json` —— 若该联赛还没有适配器，加一条（URL 模板 / 事件流形态 /VAR 是否明列 / 母版策略）。**先实抓验证再写**，并把验证日期与样例记进 `verified`。
2. `assets/teams.json` —— 加一条：中文名、英文名、`league`、俱乐部 slug 与 id（**这两项各联赛含义不同**：英超是数字 id、法甲是赛季绑定的 id、德甲是 `DFL-CLU-…`、西甲是 slug）、官方集锦频道、品牌色、原声语言、宿敌表。
3. 跑 `python3 scripts/resolve_match.py <key> --dry-run` 看它打算抓哪几个面；再跑真抓，核对 fact pack 的每个字段是否可解析。德甲/英超的 fact pack 会带 `lineup_url`（liveticker→/lineup、overview→/lineups）；阵容仍要单独取。
4. 跑 `python3 scripts/verify_all.py`（十个 selftest 聚合回归，见 SKILL.md「一条线跑通」），或逐个：`resolve_match.py selftest` · `resolve_week.py --selftest` · `uefa_facts.py --selftest` · `standings.py --selftest` · `build_report.py --selftest` · `build_pages.py --selftest` · `render_pages.py --selftest` · `check_pages.py --selftest` · `check_roster.py selftest` · `build_publish_facts.py --selftest`。
5. ⚠️ `find_master.py` / `check_windows.py` / `probe_scoreboard.py` / `read_scoreboard.py` 是已退役的视频线（见 SKILL.md「视频线已退役」）留下的脚本名，本 skill 的 `scripts/` 目录里**已经没有这几个文件**——新增球队时不要再按这些命令去验。`official_channels` 只是 `assets/leagues.json` 的 `highlights` 字段，供下游视频/发布类 skill 读取，核对字段写得对不对即可，不用跑脚本。

**不要**把球队专有事实（某场比分、某个进球分钟）写进 `SKILL.md` 或 `teams.json` —— 那是**每场比赛的事实**，走官方比赛页。注册表只放**不随比赛变的东西**：URL 模式、频道、队色、口径。

---

## 7. 抓不动就明说

`assets/leagues.json` 的 `event_stream` 字段就是这件事的机检版：解析器在 fact pack 里写明这个联赛的事件流形态，`capability_report()` 对 `var_exposed=false` 的联赛输出警告。**事实源能力不足时要显式降级，不要用二手数据悄悄补齐** —— 编出来的解说比没有解说更糟。

---

## 8. 母版检索：官方频道优先，比分是硬判据

`find_master.py` 用 yt-dlp 的 `ytsearch` 跑两轮（普通 / extended），把候选按三件事排序：

1. **官方频道**（+100）：只认精确的 `uploader_id` / `channel_id`。子串匹配会把 `Sky Sports Premier League` 误判成官方，已经用精确 handle 修掉；
2. **标题比分与 fact pack 一致**（+30；写反了 −50）：同名对手、反向比分（1-0 vs 0-1）在搜索结果里很常见；
3. **时长**（300–1500s +20）：8 分钟成片需要母版有足够素材；不足 180s 会显式警告。

各队实际排到的官方频道：

| 队伍 | 官方频道 handle | 备注 |
|---|---|---|
| 巴塞罗那 | `@FCBarcelona` / `laliga` | LALIGA EA SPORTS 的 3 分钟集锦通常排第一 |
| 利物浦 | `@LiverpoolFC` / `premierleague` | overview 内嵌的官方视频可作交叉核对 |
| 多特蒙德 | `@BVB` / `@bundesliga` | BVB 官方 6 分钟版通常排第一 |
| 巴黎 | `@Ligue1` / `@PSG` | Ligue 1 官方单场集锦（约 5.5 分钟）比 PSG 片段完整 |

⚠️ 排名只是证据，不是拍板。公共搜索结果会变，频道也可能仿冒；`--download` 只在显式要求时执行，下载后仍要人眼确认是这一场（比分牌 / 队徽 / 日期）。

---

## 9. 跨赛事（欧战）事实源矩阵

实测日期：**2026-11-07**（欧冠 MD4 那周）。前八节讲的都是**本联赛**的面；默认阵容的五支队这一周有四支打欧冠、一支打欧联 ⇒ **只查联赛官网必然查不到**，这一节是欧战那一面。

### 9.1 UEFA 结构化接口（跨赛事唯一结构化源）

| 用途 | 端点 | 实测 |
|---|---|---|
| 按日期列比赛 | `GET https://match.uefa.com/v5/matches?competitionId={id}&fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD&limit=100&offset=0` | `competitionId=1`（欧冠）有数据 |
| 单场详情 | `GET https://match.uefa.com/v5/matches/{id}` | 带 `playerEvents`，**只有射手**，精确到分秒 |
| 赛事列表 | `/v5/competitions` | **404** |
| 单场子路径 | `/matches/{id}/events` · `/timeline` · `/lineup` · `/matchfacts` | **404 / 400**，别试 |

抓取口径：`curl -s --compressed -H "User-Agent: Mozilla/5.0"`（不加 UA 会拿到空壳）。

⚠️ **欧联/欧协没有可用的列表接口**：实测 `competitionId=2/3/4/5` 全部返回 `[]`（空数组，不是报错）。官网 HTML 里也不暴露 competitionId。⇒ **欧联赛次发现不了**，这是 `assets/leagues.json` 里 `discovery_gap` 字段存在的理由：欧战里只有欧冠能靠接口发现，欧联/欧协必须靠俱乐部官网的赛报找场次。

本轮实测到的欧冠 id：巴萨 2049607、巴黎 2049612、利物浦 2049620、多特 2049616。

对应脚本：`scripts/uefa_facts.py`（事件归一，未识别的子键不静默丢弃）、`scripts/resolve_week.py`（本周已完赛判定 + 俱乐部赛程兜底）。

### 9.2 俱乐部官网的三类面（AC 米兰实测）

| 面 | URL 形态 | 给什么 | 不能干什么 |
|---|---|---|---|
| **赛程页** | `/en/season/active/schedule/all` | 「Next Games」块 = **未赛场次**（日期 / 对阵 / 球场 / 轮次） | **不能定「本周已完赛」**——它只给未来 |
| **比赛页 / 赛报** | `/en/news/articles/{赛事}/{日期}/{slug}` | 进球 / 黄牌 / 红牌 / **双方首发** / 裁判 / 剧情细节 | 常常**没有上座人数**、没有 VAR 判决 |
| **sitemap** | `/sitemap.xml`（本轮 3.7 万 URL） | 找比赛页 URL 的索引 | 不含内容 |

三个面的分工固定：**赛报 = 已完赛场的事实源；赛程页 = 未来面；sitemap = 找 URL**。另外官方有「赛程公告」类文章（意甲第 6–12 轮日期表）——**轮次日期的权威源**，比赛程页可靠（赛程页只显示下一场）。

### 9.3 五队官网实测（2026-11-07）

| 队 | 官网面 | 实测能读到 |
|---|---|---|
| 利物浦 | `liverpoolfc.com` 比赛页 | 页面 RSC 载荷含**完整 timeline**（Goal / YellowCard / Sub + 分钟 + 双方 clubId） |
| 多特 | `bvb.de` 赛报 | 进球 / 牌 / 双方首发 / 换人分钟 / 裁判 / 观众数 |
| 米兰 | `acmilan.com` 赛报 | 进球 / 牌 / 红牌 / 双方首发 / 裁判 / 剧情；**无上座人数** |
| 巴黎 | `psg.fr` 比赛页 | 逐分钟文字直播（含换人与 VAR 句） |
| 巴萨 | `laliga.com` 俱乐部页 + 比赛页 | 见 §1（欧冠那场也在 laliga 的俱乐部页里） |

### 9.4 本轮实测的三个坑

1. **意甲联赛官网这一轮抓不动**：`en.legaseriea.it` 队页能渲染但 Calendar 段**无数据**；`api-sdp.legaseriea.it` 的路径没解出来；firecrawl 抓 `legaseriea.it` 首页 socket hang up。⇒ 意甲队落到欧联时，**只能靠俱乐部官网**（米兰就是走的这条路）。
2. **官方页也会写错队名**：BVB 赛报的客队小标题误写成 "Sevilla"（模板笔误，实为贝蒂斯）。⇒ 官方页的**小标题不是事实源**，以正文事件里的对手名为准；旁白绝不能照抄小标题。
3. **官方页没有的轴就是没有**：米兰赛报没给上座人数 ⇒ fact pack 的 `gaps` 里记一条，旁白不补、不猜（见 §10 第 3 条）。

---

## 10. 俱乐部官网兜底顺序

问「这场的事实去哪拿」时按这个顺序走，**每一步都记下走了哪条**（fact pack 的 `source_url` / `gaps`）：

1. **UEFA 结构化接口** —— 有 competitionId 时首选（给精确到分的射手事件）。
2. **联赛官网**（本联赛）—— 比赛页（事件流）+ 赛程页（排序键）。
3. **俱乐部官网赛报** —— 欧战/杯赛场景的主力：已完赛场的事实源（首发 / 牌 / 裁判 / 剧情）。
4. **俱乐部官网赛程页** —— 只给**未赛场次**，只能当未来面与发现面。
5. **俱乐部 sitemap** —— 找上面两类页面的 URL。
6. **二手源**（ESPN / 维基 / 论坛 / 社媒）—— **只用于定位官方页 URL，不作事实源**。
7. **全都不通** —— 显式报 `data_gap`，**不冒充「本周无已完赛」**。

三条由此固化的规矩：

1. **发现面与定序面分开**：赛程页能发现比赛，但**没有日期/排序键的候选不参与评选**（`resolve_week.py` 的纪律同 §1）。
2. **官方页的每个字段都要落到事实包**：官方写了就采信，但**小标题/模板字段不可信**（§9.4 第 2 条）。
3. **官方页没有的轴显式降级**：上座人数、VAR 判决、xG、受伤——官方没写就是没写，记进 `gaps`，旁白不补、不猜。**编出来的解说比没有解说更糟**（同 §7）。

