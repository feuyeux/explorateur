# Skills 总路由

先看交付物，再看手里已有的素材。只需要查询时，在仓库根运行下列命令。它们直接读取 SKILL.md，不会运行技能、生成视频或发布内容。

```bash
pnpm exec feuille skill --help
pnpm exec feuille skill list
pnpm exec feuille skill find 跟读
pnpm exec feuille skill find AI 周报 --json
pnpm exec feuille skill show lesson-scene --json
```

`find` 在名称、用途、请求示例中匹配全部关键词，忽略大小写和全半角。排除项不参与搜索。无匹配返回 1，JSON 模式输出空数组。参数用错返回 2。用 `show` 看完整输入契约和转交边界，执行时打开返回的 `path` 阅读具体步骤。下文 `feuille` 均可在仓库根通过 `pnpm exec feuille` 运行。

## 按任务选择

| 目标 | 已有素材或关键区别 | 入口 |
|---|---|---|
| 语法图谱 | 需要点选语素，比较时态、体貌和中文语序 | [grammar-atlas](grammar-atlas/SKILL.md) |
| 单词图鉴 | 一个词，生成插画和环形词卡 | [vocab-infographic](vocab-infographic/SKILL.md) |
| 一页纸海报 | 需要精确排版、字体和逐字着色 | [one-page-poster](one-page-poster/SKILL.md) |
| 多语种系列产线 | 多期词汇/美食/短语插画与跟读系列（`series/*`） | [multilingual-series](multilingual-series/SKILL.md) |
| 场景课件 | 从创意写剧本，解析、校验或配音 | [lesson-scene](lesson-scene/SKILL.md) |
| 人物与场景绘制 | 检查人设、表情、背景和装置 | [character-rig](character-rig/SKILL.md) |
| 卡片跟读视频 | 已有卡片，逐词同步高亮 | [karaoke-video](karaoke-video/SKILL.md) |
| 多幕评书 | 人物资料、分幕与说书人 | [storyteller-video](storyteller-video/SKILL.md) |
| 音乐导赏 | 真实录音与乐谱，按音符或和弦标注 | [music-annotate-video](music-annotate-video/SKILL.md) |
| 实拍母版方案 | 缺原始画面，先选线、估算并逐次确认 | [video-generation](video-generation/SKILL.md) |
| 实拍配文 | 已有母版，叠加字幕和旁白 | [multilingual-video-poetry](multilingual-video-poetry/SKILL.md) |
| 技术图解解说 | 长篇技术盘点、论文拆解、科普：纯黑底动画舞台（20 个模板，含 three.js 地球 / 谱系树）+ TTS 旁白 + 章节进度条 | [tech-explainer-video](tech-explainer-video/SKILL.md) |
| 配乐 | 单独制作音乐并测量增益 | [bgm-bed](bgm-bed/SKILL.md) |
| 足球周报 | 球队近况与联赛排名，静态多页 | [league-weekly-report](league-weekly-report/SKILL.md) |
| AI 日报或周报 | 来源台账、新闻去重与版面 | [ai-daily](ai-daily/SKILL.md) |
| 12 语客观新闻 | 每日 24h 窗、目标语 + 中文对照、来源台账与网页版面 | [objective-news](objective-news/SKILL.md) |
| 发布文案 | 交付本地稿件 | [publish-copy](publish-copy/SKILL.md) |
| 发布清单、草稿或投稿 | 指定平台和目标状态，先做本地检查 | [multilingual-video-publishing](multilingual-video-publishing/SKILL.md) |

## 完整产线（完成定义）

单项任务按对应技能的交付和验收要求收工。只写文案、查课件或做语法图谱时，验收通过即可交付。完整内容项目按下表逐层检查，列出缺口与未验证项。上传草稿、公开发布和消耗额度的生成各自需要明确授权，详见 [AGENTS.md](../AGENTS.md)。

| 层 | Cluster A 海报驱动 | Cluster B 实拍驱动 | Cluster C 真实录音驱动 | Cluster D 周报版面 | Cluster E AI 日报版面 | Cluster F 12 语客观新闻 | Cluster G 技术图解解说 | 完成判据 |
|---|---|---|---|---|---|---|---|---|
| 画面层 | `one-page-poster` → `karaoke-video`（单卡片）或 `storyteller-video`（多幕评书）或 `multilingual-series`（多语种系列） | `multilingual-video-poetry` | `music-annotate-video`（乐谱/录音对齐 + 音符和弦标注） | `league-weekly-report`（6 页 HTML → 1080×1440 PNG） | `ai-daily`（头版 + 6 版详情 HTML） | `objective-news`（12 语网页：总览 + 各语种版面） | `tech-explainer-video`（纯黑底 20 模板动画舞台 + 章节进度条） | build 退出 0 + `verify_sync` 全过（A）/ 母版与字幕验收（B）/ 逐场景对账 0 帧 + 含墨扫描 + `validate-facts` 全过（C）/ `check_pages` 全过（D）/ `check_daily` / `check_weekly` 全过（E）/ `check_news` 15 项 + selftest 15 凿洞全过（F）/ `check_video` 全过（G） |
| 音频层 | `bgm-bed`（各线读同一条床，压法不同） | 同左 | 真实录音摘录 + TTS 旁白（**不生成床**；旁白期 ducking） | **不适用**（静态版面，无音轨） | **不适用**（静态版面，无音轨） | **不适用**（静态网页，无音轨） | TTS 旁白 + 可选 `bgm-bed` | `gen_bgm` 判据全绿，床长 ≥ 成片时长（A/B）/ `audio.tracks[]` 偏移与 envelope 实测，聆听段全电平（C）/ 旁白轨时长与画面对齐（G） |
| 混后验收 | 床位 22 dB（旧基线 15–18 dB） · 连续性 ≥ −45 dBFS · 平稳性 ≤ 12 dB · LUFS 配比 ≥ 8 dB | 同左（侧链压法） | −14 LUFS / TP −1.5 / LRA 11 · 音画流差 <50ms | **不适用**；改判：每页数字可溯源 + 底色实测 + 降级显式标注 | **不适用**；改判：摘要可溯源 + 数字逐字对账 + 失败信源显示为「失败」 | **不适用**；改判：摘要可溯源 + 数字对账 + 失败信源显示「失败」+ 立场逐条徽章 | 音画流差 <50ms + 帧率/分辨率/黑屏检测全过 | 五项全过（A/B）/ 响度与音画差全过（C），数字记进项目文档 / `check_pages` 全过（D）/ `check_daily` 27 项全过（E）/ `check_video` 全过（G） |
| 收尾层 | `publish-copy`：竖屏 → 小红书/抖音，横屏 → B站 | 同左 | 同左 + 制作信息页（credit 卡长固定、数字实测） | 同左 + `publish/facts.json` 数字溯源表 | 同左 + `items.json` 机读台账（每条带来源与原文链接） | 同左 + `items.json` 台账（每条带来源地址、摘要与中文对照）；无发布词线 | 同左 + `facts.json` 数字溯源表 | 每平台一份 `publish/*.md` + no-hard-wrap 自检 0 违规；`feuille copy check --facts` 统一吃平铺对象 / `music-facts/v1` / 数组三种 schema；C 另需 `facts/sources` 校验 0 错；D 另需 `build_publish_facts` 产表 |
| 发布执行 | `multilingual-video-publishing` | 同左 | 同左 | 同左（**多图笔记发布器未实现**——本 skill 只出素材与发布词） | 同左（**多图发布器未实现**——本 skill 只出日报版面） | 无（只出本地网页；要发布转 `multilingual-video-publishing`，未接） | `multilingual-video-publishing` | 需用户明确指令，agent 不自动碰；平台回列表核验通过 |

细则各归各的 SKILL.md / field notes，本表只定「到哪才算完」。

## 三层归属模型

| 层 | 是什么 | 落点 |
|---|---|---|
| **skill** | 说明书：怎么用 + 工作样例 + 诊断脚本 | `skills/<name>/` |
| **library** | 被 ≥2 个 skill 用的业务实现，或跨产线共用的判定源 | @feuille/core |
| **infrastructure** | 与业务无关的底座：平台解析、缓存账本、打包、CLI 路由 | @feuille/core · @feuille/cli · @feuille/dsh-plugin |

**归属唯一，跨用不另写。** 例如 `tts` 归 library，`karaoke-video` 与
`multilingual-video-poetry` 都用它——但不许任何一方在自己目录里再实现一份。

`ownership.json` 是归属的唯一事实源；每个 SKILL.md 的 `## 代码归属` 段用
`拥有模块：a, b` 那一行声明自己的地盘，与清单**双向机检**。

## 多处易混能力的唯一归属

| 能力 | 归谁 | 不要在别处实现 |
|---|---|---|
| 多语种字体子集 / 逐字着色 / 塑形 | `one-page-poster`（说明书）＋ `library/textlayer`（实现） | 视频 skill 需要新字形时，回 poster 的 `fonts.json` 加并重跑 `feuille poster fetch-fonts` |
| 12 语种规范顺序 | `one-page-poster` §Conventions | 其余 skill 引用，**不另抄一份** |
| TTS / 音轨 | `library` 的 `tts`、`audio` | 不许任何 skill 私藏一份合成逻辑 |
| 脸型 / 表情 / 装置规格注册表 | `library` 的 `rig`、`devices` | `persona.ts` 与 `scene_schema.ts` 取**同一份**，不抄名单（纪律 7） |
| BGM 床的**生成与床位定标** | `bgm-bed` | 不在任何 skill 里另写一份音乐生成调用或 `gain` 反推。可用本地合成、Lyria（`feuille bgm gen`）与 MCode 内置音乐（`matrix`，见 `bgm-bed` SKILL.md）；不往全局 `music-generation` skill 路由 |
| BGM 的**混音压法** | 看画面来源 | 海报驱动 → `karaoke-video` 的线性 `amix`；实拍驱动 → `multilingual-video-poetry` 的侧链压缩 |
| 多幕评书**导演层**（幕表 schema / 镜头 / 叠化 / 醒木） | `storyteller-video` | 词级时间轴与合片复用 `karaoke-video` 的脚本，不另写；说书人编外专班走 `core.data.storytellers()`，不进班底 roster |
| 主题色与基础排版样式表 | `skills/theme-tokens.css` · `skills/typography-base.css` | `one-page-poster` / `vocab-infographic` / `multilingual-series` 共用唯一主题色变量（`@feuille/poster` `assemble` 自动兜底加载），各产线不另抄 hex |
| 封面 | 看画面来源 | 海报驱动 → `one-page-poster` 的 `feuille poster make-covers`；实拍驱动 → `@feuille/core` 的 `covers`（`feuille cover make` / `feuille cover check`） |
| 发布词 | `publish-copy` | 发布执行 → `multilingual-video-publishing` |

## 新增技能

1. 在 `skills/<name>/SKILL.md` 创建说明。目录采用小写短横线命名，约定头部字段顺序如下。用途写正向触发词，排除项单独写一行。正文各段可穿插工作流、失败处理和参考材料。
2. 在本页路由表加入相对链接，在相邻技能的「边界」段用反引号标明转交目标。补充可复用的示例或夹具，项目产物放在 `examples/<项目名>/`。
3. 在 [ownership.json](../ownership.json) 的 skills 下登记。无专属模块时填 `{}`，有模块时同步更新[模块地图](../README.md)和「拥有模块」一行。共享模块仅登记在 library 或 infrastructure。
4. 运行 `pnpm check:skills` 检查目录、命令、契约、归属和示例。再用 `pnpm verify` 跑全量验证。技能单测放在 `skills/<name>/test/*.test.ts`，自动参与两轮验证。为新增判据同时提供有效样例和反例。

```markdown
---
name: example-skill
description: >
  用中文和英文概括适用任务与触发词。
  Not for 列出容易混淆的任务及转交方向。
---

# 技能名称

## 快速开始

- 示例：一句实际请求。
- 输入：完成任务所需的最少信息。
- 交付：返回的文件或结果。
- 验收：可以实测的成功条件。

## 前置输入契约

写清字段、默认值、缺失时的处理方式和授权边界。

## 工作流

给一条从样例开始可以复现的路径，注明副作用和失败处理。

## 边界

把相邻任务转交给 `lesson-scene` 等实际存在的技能。

## 代码归属

拥有模块：（无）
```
