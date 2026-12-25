---
name: multilingual-series
description: >
  多语种多集系列视频与分格海报产线：按集批量生成 12 语种美食词、水果贴纸词汇或短语句式对照海报、封面与卡拉OK跟读视频。Multilingual multi-episode vocab, fruit, food, and phrase series.
  Not for 单张单词图鉴（vocab-infographic）、逐语素语法讲解（grammar-atlas）、单支非系列跟读视频（karaoke-video）或实拍字幕（multilingual-video-poetry）。
---

# Multilingual Series（12 语种多集系列产线）

## 快速开始

- 示例：把六个法语句式或一组水果/美食词做成 12 语种分集海报与跟读视频系列。
- 输入：人审全系底稿（词表/句式表）、选定的系列形态（`foodnames` / `fruit-vocab-series` / `phrase-series`）、每集读音与转写清单、音色与画幅。
- 交付：每集 12 语种海报 PNG、三平台封面（横/竖/3:4）、双画幅跟读成片、`publish/facts.json` 与 `manifest.json`。
- 验收：字体子集收敛、版式不溢出、配音词边界零缺失、`verify-sync` / `scan-blank` / `check-edges` 全绿，并人工抽帧核验。

本技能是**多集同构 12 语种系列**的统一编排入口（合并原 `fruit-vocab-series`、`phrase-series` 与姊妹产线 `series/foodnames`）。三类系列共享同一套底层链路——字体子集、逐字着色、TTS、合片、验收全部调用 `feuille <组> <命令>` 与 `series/_shared/` 的唯一实现，差异只在**单格布局形态**与**素材类型**：

| 系列形态 | 产线目录 | 单集内容 | 独有步骤 |
|---|---|---|---|
| **单词 + 例句**（美食名称） | `series/foodnames/` | 1 词 × 12 语 + 语境例句 | 句子门（画面句 == 配音句）、词源借词统计 |
| **四词贴纸词汇**（水果系列） | `series/fruit-vocab-series/` | 4 词 × 12 语 + 4 张扁平贴纸插画 | 插画生成（`gen_art.mjs --engine matrix\|mmx`）、去影与风格门 |
| **六句双语对照**（短语句式） | `series/phrase-series/` | 6 条源语句式 × 12 语地道说法 | 省略号位置核对、Range 墨迹宽拟合 |

12 语种规范顺序的唯一事实源在 `one-page-poster` §Conventions，本技能直接引用，不另抄一份。

## 前置输入契约

开工前必须明确以下 5 项，缺哪项先问哪项，绝不用占位词往下跑：

| # | 必须明确 | 缺了会怎样 |
|---|---|---|
| 1 | **系列形态与人审全系底稿**（词表或句式表 `.md` / `.json`，含地区变体或地道表达取舍记录） | 一格拼写/译法错，海报与配音整集作废 |
| 2 | **每集读音/转写核对清单过审**（单词/贴纸系列用 `assets/template/transliteration-checklist.md`；句式系列另核省略号位置与分词） | 阿/希/天城文转写错或从句省略号放反，直接烙进画面 |
| 3 | **插画风格与引擎**（仅贴纸词汇形态需要：`matrix` 或 `mmx`，同集不得混引擎，须先过联络表样张） | 40 张不成套或风格漂移 |
| 4 | **配音音色、token 切分与 BGM 方案**（12 语种音色；token 须为配音文本连续字符区间；BGM 走 `bgm-bed`） | 词边界为 null 导致高亮错位，或床位失衡 |
| 5 | **画幅与落位目录**（`landscape` / `portrait`；内容产物落 `examples/<proj>/`，不入库） | 成片期返工或污染仓库根 |

## 流程

### Stage 1 · 底稿派生与前置核对（一次，人审硬门）

- **改词只改底稿，绝不手改派生物 JSON**：
  - 贴纸词汇：`pnpm exec tsx series/fruit-vocab-series/build_fruitlist.mjs [--force]`
  - 短语句式：`pnpm exec tsx series/phrase-series/build_list.mjs --project examples/<proj> [--force]`
  - 单词例句：逐集编辑 `series/foodnames/data/epNN-<slug>.json`
- 词形与注音体系沿用 `vocab-infographic`（汉语注音符号、日文 Hepburn、韩文 RR-2000、印地 ISO 15919、阿文 DIN 31635、希文 ISO 259）。
- 贴纸插画形态先跑 `pnpm exec tsx series/fruit-vocab-series/gen_art.mjs --engine <matrix|mmx>`（主体只写外观特征不写词名；`mmx` 必经 `strip_shadow.mjs`；风格判据见 `assets/template/illustration-style.md`）。

### Stage 2 · 单集全链构建与机检

```bash
# 美食单词 + 例句形态
pnpm exec tsx series/foodnames/run_episode.mjs --data series/foodnames/data/ep01-sushi.json --out examples/foodnames-ep01

# 水果四词贴纸形态
pnpm exec tsx series/fruit-vocab-series/run_episode.mjs --episode 1 --out examples/fruitnames-ep01

# 短语六句对照形态
pnpm exec tsx series/phrase-series/run_episode.mjs --project examples/<proj> --episode 1 --formats landscape,portrait
```

各形态的完整链均严格按顺序执行、任一步红即停：

1. **源文件与字体子集收敛**（`series/_shared/glyphs.mjs` 调 `audit-charset` 迭代至零缺字）
2. **字体抓取与组装**（`feuille poster fetch-fonts` + `feuille poster assemble`）
3. **韩语逐音节补丁实测注入**（`feuille poster measure-korean`，贴纸/单词形态自动检出融合音节走 `.cv`）
4. **海报与三平台封面渲染**（`feuille poster render`：海报 1240×1754@2x，封面 `1920×1080` / `1080×1920` / `1080×1440`）
5. **版式与色彩叠印门**（`audit-charset` / `verify-colors` / `check-overlay` / 句子门）
6. **配音与词边界门**（`feuille karaoke tts`，任一 token `start/end` 为 null 或音长短于末 token 当场判死）
7. **旁白实测与 BGM 定标**（`series/_shared/media.mjs` 量真实语音窗能量加权 RMS；出床与 gain 定标交 `bgm-bed`，床位 = 旁白下方 **22 dB**）
8. **帧精确合片与三道成片门**（`feuille karaoke build` → `verify-sync` → `scan-blank` → `check-edges`）
9. **发布侧产物**（`publish-copy` 写三平台 H2 发布词 → `series/_shared/publish.mjs` 经 `core.manifest.parseH2Copy` 直接出 `manifest.json` + `facts.json`）

### 版式与配音硬口径

- **暗词不透明度 ≥ 0.45**，当前词高亮落品牌色（不抄 `karaoke-video` 默认 `0.18` 暗灰）；
- **格内同字号**；短语类长句墨迹宽必须用 `Range` 量（不能量 flex 盒），且在 `document.fonts.ready` 后拟合；
- 句间用该语种分隔标点留气口，**结尾不带标点**（防吞最后一个词边界），配音文本绝不混入音色未覆盖的文字系；
- **机检全绿 ≠ 做对了**：按 `assets/template/delivery-checklist.md` 逐项抽帧人眼核验（重点看 RTL 阿/希方向、天城文 matra、竖版题头）。

## 幂等与落位

- 生成类命令默认不覆盖（需要覆盖显式传 `--force`；`gen_art.mjs` 支持 `--only` 单张重跑）；
- 内容产物一律落 `examples/<proj>/`（不入库）；可复用模板与样例落 `skills/multilingual-series/assets/`（入库）。

## 边界

- 逐词对齐、语素拆解与交互语法对照 → `grammar-atlas`
- 单个词的生成式图像图鉴（不走 HTML 渲染/合片）→ `vocab-infographic`
- 单张海报字体子集 / 逐字着色 / 封面底层机制 → `one-page-poster`
- 单支非系列卡拉OK跟读视频 → `karaoke-video`
- 多幕评书 → `storyteller-video`；实拍母版压字幕 → `multilingual-video-poetry`；出实拍母版 → `video-generation`
- BGM 床生成与床位定标 → `bgm-bed`
- 写三平台发布词 → `publish-copy`；平台投稿与核验 → `multilingual-video-publishing`

## 代码归属

拥有模块：（无）

系列编排脚本位于 `series/`（共用工具在 `series/_shared/`，三类形态在 `series/foodnames/`、`series/fruit-vocab-series/`、`series/phrase-series/`），消费 `feuille <组> <命令>` 与 `@feuille/core` / `@feuille/poster` / `@feuille/karaoke` / `@feuille/bgm` 的唯一实现。事实源见 `ownership.json`。

## Resources

- `assets/template/transliteration-checklist.md` — 单词/贴纸系列每集 48 行注音与转写核对模板
- `assets/template/illustration-style.md` — 贴纸插画风格判据与 `matrix` / `mmx` 引擎口径
- `assets/template/delivery-checklist.md` — 每集交付前抽帧与机检核对清单
- `assets/example/` — 完整工作样例（`expression-poster.html` / `expression-video.html` / `expression-voices.json` / `expression-fonts.json`）
- `series/_shared/` — 三条系列共用的逐字着色、字体子集收敛、跨平台音视频探针/旁白实测、H2 发布词直出 manifest 工具
