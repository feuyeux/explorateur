---
name: phrase-series
description: >
  短语/句式对照系列：一集 = N 条「源语言句式 × 12 语种说法」，出 12 语种分格海报 +
  一语言一幕的卡拉OK成片（每幕 6 行：源语句 + 本语种说法，念到哪行哪行提亮）+ 三变体
  封面 + 发布词。与 fruit-vocab-series 同族但**内容本体是句子不是单词**：没有插画、
  没有逐字素着色，靠「源语句 ↔ 本语种说法」的对照读法；judge 口径是句子门（画面句 ==
  配音句）+ 词边界门 + 四道成片机检。产线实现在 usine/tools/expressions/。
  Not for 单词词汇图鉴（vocab-infographic）、水果/菜品系列（fruit-vocab-series /
  tools/foodnames）、实拍母版压字幕（multilingual-video-poetry）、单卡片逐词高亮
  通用产线（karaoke-video 是它的底座，本 skill 复用它不重写）。
---

# Phrase Series（短语句式 × 12 语种）

一集 = **6 条句式 × 12 语种**。画面是「源语言句式 + 十二种说法」的对照表：
每语种一格（海报）/ 一幕（成片），格内 6 行，每行左边红字是源语句、右边大字是本语种说法。
念到哪一条，哪一行提亮、其余压到 0.45。

已验证样例：法语六句式（`Je crois que… / Je pense que… / … / Je suis sûr(e) que…`）
与六个 `n'importe …` 连词，两集 × 12 语种 × 横竖双画幅。

## 前置输入契约

开工前必须拿到这 5 条。**缺哪条先问哪条，不要拿占位词往下跑**——一格错，海报与配音一起作废。

| # | 必须明确 | 缺了会怎样 |
|---|---|---|
| 1 | **人审底稿 `data/expr-12lang.md`**：每条源语句 × 12 语种说法（含逐格取舍记录） | 派生物 `expr.json` 无从生成；机器改不了「哪句更地道」 |
| 2 | **每语种的说法必须是「母语者真会这么说」的固定表达**，不是逐词直译 | 直译版贴在海报上就是教学事故 |
| 3 | **省略号位置**（`…` 在句尾还是句首）——从句在前的语言（日/韩）必须在句首 | 画面上的 `…` 位置错＝语法讲错 |
| 4 | **配音音色与原句切分**（12 语种各一音色；token 必须是配音文本的连续字符区间） | 词级时间戳对不上，高亮错位 |
| 5 | 画幅（横/竖/都要）与是否要 BGM | 成片期返工 |

底稿的 12 语种顺序**只在 `one-page-poster` §Conventions 定义**，本 skill 引用不另抄。

## 流程（产线在 `usine/tools/expressions/`）

```bash
# 0) 人审底稿 → 派生物（改词只改 md，永远不手改 json）
node tools/expressions/build_list.mjs --project examples/<proj> [--force]

# 1) 一集全链：源文件 → 字体子集 → 海报/封面 → 配音 → 成片 → 四道机检
node tools/expressions/run_episode.mjs --project examples/<proj> --episode 1 \
  --formats landscape,portrait
```

`run_episode.mjs` 的十步每步都留痕、失败即停：

| 步 | 干什么 | 判据 |
|---|---|---|
| 1 | `build_episode.mjs`：expr.json → poster/cover/video 源 + voices + fonts | 字体子集**收敛**（缺字自动补进 fonts.json，跑不收敛就退出 1） |
| 2 | `feuille poster fetch-fonts` | 子集内嵌成功（离线可移植） |
| 3 | `feuille poster assemble` ×3 | `/*__FONTS__*/` 标记被替换 |
| 4 | `feuille poster render`：海报 1240×1754@2x + 封面 lc/pt/t34 | 封面尺寸 = 平台契约（1920×1080 / 1080×1920 / **1080×1440**，@2x） |
| 5 | `feuille karaoke tts` | 逐语种 mp3 + 词级 json |
| 6 | **配音词边界门** | 任一 token `start/end` 为 null → 退出 1（并点名语种与 token） |
| 7 | `feuille karaoke build` | 帧精确编码；每幕场景时长打印在日志里 |
| 8 | `feuille karaoke verify-sync` | 计算可知时刻抓帧 vs 状态帧像素差 |
| 9 | `feuille karaoke scan-blank` | 全片无近纯白帧 |
| 10 | `feuille karaoke check-edges` | 状态帧 4px 边缘带无墨迹（元素不出画） |

**门禁全绿 ≠ 做对了**：还要亲手抽帧看（每语种一帧 + 首尾帧），尤其是
RTL（阿/希）的省略号方向、印地语的 matra 堆叠、竖版题头是否撞页码。

## 版式口径（本项目实测出来的，不是审美偏好）

- **格内同字号**（`one-page-poster` §Conventions），逐行变字号看着散；
- **墨迹宽必须用 Range 量**（`document.createRange().selectNodeContents`），
  不能量元素盒：`.phrase` 是 flex 子项，盒子被容器夹到「可用宽」，
  `getBoundingClientRect()` 恒等于可用宽 → 长句一路放大到被裁掉
  （ep01 首版：德/西/希腊/印地四行右缘被切）；
- **拟合必须在 `document.fonts.ready` 之后，且再补几次定时重排**：字体未就绪时
  行高按回退字体算，拟出来的字号偏大，真字形落下来就压穿下一行；
- **横版行 = 三列**（序号 / 源语句 / 本语种说法）：上下堆叠会留出右半边大片空白；
  竖版才改回上下堆叠；
- **竖版题头**：1080 宽装不下「英文大题 + 页码」，页码挪到页脚右侧、题头降到 15px；
- **本语种说法与源语句共用视觉层级**：源语句红、字号小、定宽右对齐；说法墨色、大字。

## 配音口径

- 一语言一段音频，6 条说法按顺序念，句间用**该语言的分隔标点**留气口
  （`，` / `، ` / `, `）——实测不产生 null token；**结尾不带标点**
  （尾随标点会吃掉最后一个 token 的边界，见 `karaoke-video` 的 `references/av-sync.md` §1b）。
- token = 词（有空格的语言）/ 字（中、日）：中文逐字高亮比整句一次性亮可读得多。
- 配音文本里**不许混进该音色不覆盖的脚本**（中文音色丢西里尔/阿语/天城/希伯来），
  否则整段 token 拿不到边界。

## BGM 床

`bgm-bed` 的三条出床线里，**本机常态是 `local`**（无 `GEMINI_API_KEY`）。本地合成线
由 `tools/expressions/make_bed.mjs` 出（纯正弦叠加 + 80 Hz 高通 + 两级 2600 Hz 低通，
无底鼓），判据一个字不另写：生成后跑

```bash
feuille bgm gen --out bgm_raw.wav --recheck --narration-rms-db <实测旁白 RMS>
```

拿频段/拍速/床长判据与 `suggested_gain`（床位 = 旁白下方 **22 dB**）。gain 写进
`video.json` 的 `bgm.gain` 再重跑 `karaoke build`——**gain 是派生值，不是抄来的常数**。

## 幂等与落位

- 生成类脚本默认不覆盖（`build_list` 要 `--force`），`run_episode` 每次重渲海报与封面，
  中间产物（`frames/`、`tts/`、`font*.css`）可删可重生；
- 内容产物落 `usine/examples/<proj>/`（不入库）；可复用资产（模板、交付前清单）落
  `skills/phrase-series/assets/`（入库）；
- `examples/<proj>/.home` 是本机沙箱的 HOME 垫片（Chromium 要在可写目录建
  user-data-dir），**不是产物**，删掉会自动重建。

## 边界

**本 skill 是「短语对照系列」的编排层**，时间轴与合片内核在 `karaoke-video`，
字体子集与排版底座在 `one-page-poster`，两者都不在这里重写。

- 单词系列（40 种水果 / 一批菜品）：→ `fruit-vocab-series`（插画贴纸 + 12 格）
- 单个词的生成式图鉴（生图模型出图，不走渲染）：→ `vocab-infographic`
- 只有一支片、没有系列化的 12 语种对照：→ `karaoke-video` 直接做（本 skill 的价值在「多集同构」）
- 实拍母版压字幕：→ `multilingual-video-poetry`；出母版：→ `video-generation`
- 床的生成与床位定标：→ `bgm-bed`（本 skill 只按它的判据取 gain）
- 写发布词：→ `publish-copy`；真的点发布：→ `multilingual-video-publishing`

## 代码归属

拥有模块：（无）

产线编排在 `usine/tools/expressions/`（`build_list.mjs` / `build_episode.mjs` /
`run_episode.mjs` / `make_bed.mjs` / `templates/`），不进任何包、不进 `skills/*/scripts/`：
它们是**消费方**——字体子集、渲字、TTS、合片、验收全部调 `feuille <组> <命令>`
（@feuille/poster、@feuille/karaoke、@feuille/bgm 的唯一实现）。事实源见
`usine/ownership.json`，由 @feuille/gate 的 vitest 门禁与本段双向机检。

## Resources

- `usine/tools/expressions/build_list.mjs` — 人审底稿 md → 派生 json（省略号/标点/token 规则唯一实现）
- `usine/tools/expressions/build_episode.mjs` — 一集源文件生成器（海报/封面/视频/voices/fonts）
- `usine/tools/expressions/run_episode.mjs` — 十步全链编排 + 配音词边界门
- `usine/tools/expressions/make_bed.mjs` — 本地合成 BGM 床（无 key、无网络）
- `templates/poster_fit.js` / `templates/video_script.js` — 一个在 `tools/expressions/templates/`：
  格内组拟合（Range 量墨迹）与逐幕 token 状态机
- `assets/example/` — 完整工作样例（法语六句式 ep01 的四份源文件：
  `expression-poster.html` / `expression-video.html` / `expression-voices.json` /
  `expression-fonts.json`），照它建新集，别翻历史项目。
  ⚠️ 文件名带 `expression-` 前缀是**门禁要求**：`assets/example/` 下跨 skill 同名的文件
  必须逐字节相同（判据在 packages/gate 的 skills.test.ts），叫 `poster_src.html` 就会和
  one-page-poster / karaoke-video 的样例撞名并被判「漂移」
- `assets/template/episode-checklist.md` — 每集交付前清单（逐格过审 + 抽帧验收记录）
