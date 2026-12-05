# Skills 总路由

十六个 skill,三层。**先判断在哪一层,再选 skill**。

## 层次

```
┌─ 课件与绘制层（内容生产，不出成片）──────────────────────┐
│  lesson-scene      scene.md ⇄ scene.json + 校验          │
│  character-rig     人物 rig / 背景场景 / 人设契约校验      │
└──────────────────────────────────────────────────────────┘
┌─ 成品层（出画面）───────────────────────────────────────┐
│  Cluster A 画面由渲染生成                                 │
│    one-page-poster → karaoke-video（单卡片）              │
│                      ├→ storyteller-video（多幕评书导演层）│
│                      └→ phrase-series（一句话×12 语种系列）│
│  Cluster B 画面是实拍                                     │
│    video-generation（出母版）→ multilingual-video-poetry  │
└──────────────────────────────────────────────────────────┘
┌─ 单图层（生成式图像，不走渲染/合片）────────────────────┐
│  vocab-infographic  一个词 → 一张 12 语种词卡（生图模型出图）│
└──────────────────────────────────────────────────────────┘
┌─ 周报层（静态版面，无音轨）──────────────────────────────┐
│  league-weekly-report  五队各一页 + 五联赛排名（6 页 PNG）  │
│  ai-daily             AI 日报 + 周报（归纳式版面 HTML）      │
└──────────────────────────────────────────────────────────┘
┌─ 系列产线层（N 集 × 12 语种的批量成片）─────────────────┐
│  fruit-vocab-series  水果系列（每集 4 种 × 10 集，插画贴纸）│
│  phrase-series       短语句式系列（每集 6 句 × 12 语种，无插画）│
└──────────────────────────────────────────────────────────┘
┌─ 音频层（成片线共用）────────────────────────────────────┐
│  bgm-bed            底床生成（Lyria / 本地合成 / MCode 内置音乐）   │
│                     + 床位定标 +「不刺耳」音色口径                 │
└──────────────────────────────────────────────────────────┘
┌─ 收尾层───────────────────────────────────────────────┐
│  publish-copy               写发布词（各线共用）           │
│  multilingual-video-publishing   发平台 + 建合集 + 核验   │
└──────────────────────────────────────────────────────────┘
```

**画面产线的分水岭：有没有实拍母版。** 有 → Cluster B（母版由 `video-generation`
出：选线、提交前确认额度、取回后冻结）；只有海报/卡片 → Cluster A。
Cluster A 内部再分：**单卡片逐词高亮 → karaoke-video；多幕评书（每幕一景一镜
一转场、说书人立绘）→ storyteller-video**——它复用 karaoke 的时间轴与合片
机制，只新增导演层。**内容本体是真实录音（音乐欣赏/听辨教学）→ music-annotate-video**——
token 从词换成音符/和弦，时间轴从乐谱真值或录音实测对齐出来，装配纪律沿用 karaoke。
**内容本体是联赛周报（五大联赛五队的报纸版面，静态 PNG）→ league-weekly-report**——
版面由 HTML 排、底色取各队主色调，事实源是各联赛官方站与积分榜，取不到就留白。
**⚠️ 赛事解说视频那条线已整体退役**（原 `match-recap-video`：比分牌实测映射 +
进程×画面双轴旁白 + 字幕卡烧录 + 混音装配）——那套视频能力已从仓库删除，
要解说视频走 `multilingual-video-poetry`（实拍母版配文线）。

## 路由表

| 我要做的事 | 用这个 | 前置必须已有 | 它不管 |
|---|---|---|---|
| 一页纸海报 / 12 语种排版 / 逐字着色 | `one-page-poster` | 内容清单 + 网格规格 + 配色 | 成片视频 |
| 一个词 → 一张 12 语种词汇图鉴（生成式图像） | `vocab-infographic` | 一个名词/动词 + 逐词过审的 12 语种词表 + 中央主体描述 + 主题 | HTML/CSS 排版、成片、生图调用本身 |
| **水果系列 12 语种视频**（每集 4 种水果 × 10 集；扁平贴纸插画 + 12 语分格海报 + 卡拉OK 成片） | `fruit-vocab-series` | 过审的全系词表（40×12）+ 插画风格打样验收 | 单词图鉴（→ vocab-infographic）、菜品系列（→ tools/foodnames）、实拍画面 |
| **短语句式系列 12 语种视频**（每集 6 条句式 × 12 语种；源语句 + 各语种说法的对照海报与卡拉OK 成片；无插画） | `phrase-series` | 人审底稿（6×12 说法 + 省略号位置）+ 12 音色 + 画幅 | 单词系列（→ fruit-vocab-series）、单卡片通用产线（→ karaoke-video） |
| 海报/卡片 → 旁白视频（逐词高亮） | `karaoke-video` | 已有海报 + 各语种文案 + 音色 | 实拍画面 |
| **真实录音的欣赏科普视频**（乐谱-录音对齐 + 听辨标注 + 帧精确装配；可选 Firecrawl 史料图） | `music-annotate-video` | 公有领域录音 + 乐谱真值（MIDI/谱例）+ 实测时间码 + 选段方案（可选：史料图 + 许可记录） | 词级卡拉OK语言课、实拍字幕、生成式画面 |
| **赛事解说视频**（比分牌实测映射 + 进程×画面双轴旁白 + 旁白锚点绝对落位 + 阵容/进球/换人 + **双语字幕卡**（解说语 + 中文，覆盖注册表 14 语种）+ 双平台收尾：B站横版首页图 + 抖音竖版首页图 + 两份发布描述；**无 BGM**） | `multilingual-video-poetry`（实拍母版配文线；赛事专用那条线已退役） | 实拍母版 + 配文 | 海报/卡片画面、竖版成片、BGM 床 |
| **五大联赛周报**（五队各一页的报纸版面 + 第 6 页五联赛排名；**每队页用本队主色调**；事实源 = 官方站比赛 + 积分榜，取不到就留白降级） | `league-weekly-report` | 基准日（哪一周）+ 队伍名单 | 视频、发布执行、通用海报 |
| **AI 行业日报 / 周报**（29 家信源抓取 → 相关性闸 → 分栏去重 → 中文改写（数字逐字对账）；日报是头版导览 + 6 版条目详情，**周报（`--edition weekly`）是归纳**：头版为本周头条 3 段 + 数字 + 要闻 + 脉络，栏目版 2–3 条主线 + 支撑报道，**不是条目清单和柱状图**） | `ai-daily` | 时间窗（默认 48h；周报 168h）+ 产物落位目录 + 网关凭据 | 视频、发布执行、足球周报 |
| **人物小传 / 多幕评书**（说书人 + 每幕一景一镜一转场 + 醒木） | `storyteller-video` | 人物资料 + 幕表（文本/场景/镜头）+ 说书人 | 单卡片成片、实拍画面 |
| **出实拍母版**（选视频线 / 提交确认 / 取回冻结） | `video-generation` | 画面描述 + 画幅 + 时长 + 套餐额度状态 | 母版上的字幕/旁白/混音 |
| **实拍母版** → 配文视频（压字幕 + 侧链混音） | `multilingual-video-poetry` | **一条实拍母版视频**（由 `video-generation` 出）+ 配文 | 海报/卡片画面 |
| 生成 BGM 床 / 定床位（配文 / 教学成片用；**赛事线不铺床**） | `bgm-bed` | 成片时长 + 配器短词 + 旁白实测电平 + Lyria key（**本地合成线无 key、无网络**；Lyria 额度耗尽时用它） | 把床混进成片 |
| 新课开坑 / 课件解析 / 场景校验 / 草稿 | `lesson-scene` | 课 id + 场景骨架 + 语种范围 | 画人物与背景 |
| 画人物 / 背景场景 / 装置外框 / 校验人设 | `character-rig` | 人设字段 + 场景名（取注册表真键） | 写课件 |
| 小红书/抖音/B站 发布词 | `publish-copy` | 成品 + 核验数字 | 实际点发布 |
| 抖音/小红书/B站 批量发布、**只存草稿不发布（`--draft`）**、建合集（合集仅抖音）、回列表核验、**配额前置（B站标签上限 10、草稿箱上限 30）** | `multilingual-video-publishing` | 成片 + 发布清单 | 写文案 |

## 完整产线（完成定义）

**一个内容项目只有下表各层全齐才算完成；缺任何一层都是半成品，不许静默收工。**
任务往往以碎片进来（修一条供应商线、补一张床、改一版海报）——收工前必须拿这张表
盘点项目现状：当场补齐缺口，或者明说缺哪层、为什么不做；只字不提就是流程截断。

| 层 | Cluster A 海报驱动 | Cluster B 实拍驱动 | Cluster C 真实录音驱动 | Cluster D 周报版面 | Cluster E AI 日报版面 | 完成判据 |
|---|---|---|---|---|---|---|
| 画面层 | `one-page-poster` → `karaoke-video`（单卡片）或 `storyteller-video`（多幕评书）或 `phrase-series`（短语句式系列） | `multilingual-video-poetry` | `music-annotate-video`（乐谱/录音对齐 + 音符和弦标注） | `league-weekly-report`（6 页 HTML → 1080×1440 PNG） | `ai-daily`（头版 + 6 版详情 HTML） | build 退出 0 + `verify_sync` 全过（A）/ 母版与字幕验收（B）/ 逐场景对账 0 帧 + 含墨扫描 + `validate-facts` 全过（C）/ `check_pages` 全过（D）/ `check_daily` / `check_weekly` 全过（E） |
| 音频层 | `bgm-bed`（各线读同一条床，压法不同） | 同左 | 真实录音摘录 + TTS 旁白（**不生成床**；旁白期 ducking） | **不适用**（静态版面，无音轨） | **不适用**（静态版面，无音轨） | `gen_bgm` 判据全绿，床长 ≥ 成片时长（A/B）/ `audio.tracks[]` 偏移与 envelope 实测，聆听段全电平（C） |
| 混后验收 | 床位 15–18 dB · 连续性 ≥ −45 dBFS · 平稳性 ≤ 12 dB · LUFS 配比 ≥ 8 dB | 同左（侧链压法） | −14 LUFS / TP −1.5 / LRA 11 · 音画流差 <50ms | **不适用**；改判：每页数字可溯源 + 底色实测 + 降级显式标注 | **不适用**；改判：摘要可溯源 + 数字逐字对账 + 失败信源显示为「失败」 | 五项全过（A/B）/ 响度与音画差全过（C），数字记进项目文档 / `check_pages` 全过（D）/ `check_daily` 27 项全过（E） |
| 收尾层 | `publish-copy`：竖屏 → 小红书/抖音，横屏 → B站 | 同左 | 同左 + 制作信息页（credit 卡长固定、数字实测） | 同左 + `publish/facts.json` 数字溯源表 | 同左 + `items.json` 机读台账（每条带来源与原文链接） | 每平台一份 `publish/*.md` + no-hard-wrap 自检 0 违规；C 另需 `facts/sources` 校验 0 错；D 另需 `build_publish_facts` 产表 |
| 发布执行 | `multilingual-video-publishing` | 同左 | 同左 | 同左（**多图笔记发布器未实现**——本 skill 只出素材与发布词） | 同左（**多图发布器未实现**——本 skill 只出日报版面） | 需用户明确指令，agent 不自动碰；平台回列表核验通过 |

细则各归各的 SKILL.md / field notes，本表只定「到哪才算完」。

## 三层归属模型

| 层 | 是什么 | 落点 |
|---|---|---|
| **skill** | 说明书：怎么用 + 工作样例 + 诊断脚本 | `skills/<name>/` |
| **library** | 被 ≥2 个 skill 用的业务实现，或跨产线共用的判定源 | @feuille/core |
| **infrastructure** | 与业务无关的底座：平台解析、缓存账本、打包、CLI 路由 | @feuille/core · @feuille/cli · @feuille/dsh-plugin |

**归属唯一，跨用不另写。** 例如 `tts` 归 library，`karaoke-video` 与
`multilingual-video-poetry` 都用它——但不许任何一方在自己目录里再实现一份。

`usine/ownership.json` 是归属的唯一事实源；每个 SKILL.md 的 `## 代码归属` 段用
`拥有模块：a, b` 那一行声明自己的地盘，与清单**双向机检**。

## 多处易混能力的唯一归属

| 能力 | 归谁 | 不要在别处实现 |
|---|---|---|
| 多语种字体子集 / 逐字着色 / 塑形 | `one-page-poster`（说明书）＋ `library/textlayer`（实现） | 视频 skill 需要新字形时，回 poster 的 `fonts.json` 加并重跑 `feuille poster fetch-fonts` |
| 12 语种规范顺序 | `one-page-poster` §Conventions | 其余 skill 引用，**不另抄一份** |
| TTS / 音轨 | `library` 的 `tts`、`audio` | 不许任何 skill 私藏一份合成逻辑 |
| 脸型 / 表情 / 装置规格注册表 | `library` 的 `rig`、`devices` | `persona.py` 与 `scene_schema.py` 取**同一份**，不抄名单（纪律 7） |
| BGM 床的**生成与床位定标** | `bgm-bed` | 不在任何 skill 里另写一份音乐生成调用或 `gain` 反推。出床只有两条线：Lyria（`feuille bgm gen`）与 MCode 内置音乐（`matrix`，见 `bgm-bed` SKILL.md）；不往全局 `music-generation` skill 路由 |
| BGM 的**混音压法** | 看画面来源 | 海报驱动 → `karaoke-video` 的线性 `amix`；实拍驱动 → `multilingual-video-poetry` 的侧链压缩 |
| 多幕评书**导演层**（幕表 schema / 镜头 / 叠化 / 醒木） | `storyteller-video` | 词级时间轴与合片复用 `karaoke-video` 的脚本，不另写；说书人编外专班走 `core.data.storytellers()`，不进班底 roster |
| 封面 | 看画面来源 | 海报驱动 → `one-page-poster` 的 `feuille poster make-covers`；实拍驱动 → `multilingual-video-poetry` 的 `assets/example/封面.py` |
| 发布词 | `publish-copy` | 发布执行 → `multilingual-video-publishing` |

## 七条歧义防线

1. **description 互斥**——每个 skill 都写明「本 skill 不管什么、该转哪个」。description 是 agent 的路由依据，排除语句比介绍语句更有用。
2. **前置输入契约**——每个 SKILL.md 都有 `## 前置输入契约`，缺哪条先问哪条，不要拿占位值往下跑。
3. **边界与转交**——每个 SKILL.md 都有 `## 边界`，显式列出不做什么、转哪个 skill。
4. **事实源唯一**——规范顺序只在 `one-page-poster`；注册表现取不抄；共享实现进 `library`。
5. **代码归属唯一**——`ownership.json` + 每个 SKILL.md 的 `拥有模块：` 行，双向机检。
6. **机检**——`packages/gate` 的 vitest 门禁（@feuille/gate）机检上面全部，回归会被 `pnpm verify` 抓到。
7. **完成定义**——交付终点以「完整产线」表为准：四层不齐就是半成品。碎片任务收工前必须按表盘点，缺哪层要么补齐、要么明说，不许静默截断。

**存量代码已全部消化完**：`unclaimed` 为空，每个模块都有家——归 skill、归 library 或归基础设施。