---
name: tech-explainer-video
description: >
  技术图解解说视频：纯黑底动画舞台（2D 图解 + 可选 three.js 3D 场景）+ TTS 中文旁白 + 底部硬切字幕 + 章节进度条，把技术长文、论文盘点或架构拆解做成 16:9 解说成片。写稿时在陈述事实的基础上加脉络性 / 趣味性 / 实例性（见 references/narrative-craft.md）。一条命令从 storyboard 出成片：校验 → 逐 beat 旁白 → 逐帧渲染 → 拼接混流 → 14 项机检。Tech explainer video / animated diagram explainer / knowledge recap video built from a JSON storyboard.
  触发词：技术解说视频、知识盘点视频、论文解读视频、动画图解视频、做一期 B 站风格的解说视频、tech explainer video。
  Not for 实拍母版（`video-generation`）、实拍配文（`multilingual-video-poetry`）、单卡片逐词高亮跟读（`karaoke-video`）、多幕评书（`storyteller-video`）、乐谱与和弦导赏（`music-annotate-video`）、配乐底床（`bgm-bed`）、发布文案（`publish-copy`）或实际发布（`multilingual-video-publishing`）。
---

# 技术图解解说视频（tech-explainer-video）

把一篇技术长文做成「**会动的图 + 旁白 + 字幕 + 章节条**」的 1920×1080 解说片：
一份 JSON storyboard 描述每个 beat 的旁白、字幕与画面；`build_video.mjs` 一句命令把它变成
逐帧渲染的画面、按旁白实测时长对齐的时间线、裁尾补静音拼出来的旁白轨，以及硬切拼接的成片。
**零实拍、零视频模型、零额度消耗**——画面是 HTML/SVG 舞台截出来的，旁白走 core 的 edge-tts 缓存。

```text
storyboard（meta + chapters + beats）+ facts.json
        │  normalizeStoryboard()  校验：模板合法 / id 唯一 / 章节单调 / 每章有 beat / 字数上限
        ▼
 ① TTS     core.synthCached()     逐 beat 合成 mp3（内容寻址缓存 build/tts/），并发 4
 ② 时长    core.effectiveDur()    末词 end + 0.2s 封顶探针时长 → trim → baseFrames = ceil((trim+hold)*fps)
 ③ 舞台    Playwright + stage.html 逐 beat：mount → measure() 查溢出 → seek(k/fps) 截 anim 帧 + 1 张 hold.png
 ④ 片段    编码器：anim 帧序列 + 定格帧按 -frames:v 钉死帧数 → build/clips/<id>.mp4（缓存键 = beat 内容 + 帧数 + fps + 舞台哈希）
 ⑤ 旁白    逐 beat 解码 48k 单声道 PCM → 按 startFrame 写入总 PCM（裁尾 + 补零）→ build/voice.wav + 每 beat rmsDb
 ⑥ 成片    concat demuxer -c:v copy + loudnorm(I=-16:TP=-1.5:LRA=11) AAC 160k → video.mp4
 ⑦ 机检    check_video.mjs 14 条判据（manifest/storyboard/video/spec/frames/audio/timeline/chapters/clips/layout/hold_ink/keyframes/audio_beats/facts）
```

要**改一个 beat**（旁白 / 字幕 / 画面数据）只需改 storyboard 里那一条：TTS 命中内容寻址缓存，
片段缓存键没变的 beat 直接复用，只重渲/重编改动的那几条。

## 快速开始

- 示例：把 `assets/example/storyboard/`（79 beats / 11 章，2026 开源模型注意力机制盘点）做成 11 分 21 秒的解说成片。
- 输入：storyboard（单文件 JSON 或按章分文件的目录）+ facts.json（关键数字台账）；输出目录 `--out`。
- 交付：`video.mp4`（h264 1920×1080 30fps yuv420p + AAC 48k 双声道）、`manifest.json`、`storyboard.json`、`facts.json`、`frames/chapter-XX.jpg`、`build/layout.json`。
- 验收：`build_video.mjs` 末尾机检 14/14 PASS（`check_video.mjs --self-test`：好数据放行 + 19 个凿洞逐个被抓）；`frames/` 每章关键帧与若干 `build/beats/<id>/hold.png` 人眼复核无溢出、无空帧。

## 一条线跑通

```bash
# 仓库根（explorateur）；先 pnpm install。Playwright 走 packages/publish 的可选依赖，浏览器/编码器走 core 的 platform 解析。
# ① 出片（校验 → TTS → 渲染 → 混流 → 机检；机检红则退出码 1）
pnpm exec tsx skills/tech-explainer-video/scripts/build_video.mjs \
  --storyboard skills/tech-explainer-video/assets/example/storyboard \
  --out examples/tech-explainer-video-2026

# ② 只跑机检（对已有产物）
pnpm exec tsx skills/tech-explainer-video/scripts/check_video.mjs examples/tech-explainer-video-2026

# ③ 机检反向验证（合成好树必须 PASS → 19 个凿洞逐个 FAIL）
pnpm exec tsx skills/tech-explainer-video/scripts/check_video.mjs --self-test
```

旗标：

| 旗标 | 默认 | 说明 |
|---|---|---|
| `--storyboard <file\|dir>` | 必填 | 目录形态：`NN-meta.json`（`{meta, chapters}`）+ 排序拼接的 `NN-*.json`（beat 数组）。文件形态：`{meta, chapters, beats}` |
| `--out <dir>` | `examples/<slug>` | 产物目录；`build/`（tts、beats、clips）留在里面做增量缓存 |
| `--facts <path>` | 自动找 | 目录形态先找 `<dir>/facts.json` 再找上一级；文件形态找同目录 |
| `--only b01,b02` | 全部 | 只重渲指定 beat（其余必须已有缓存，调试用） |
| `--force` | 关 | 忽略片段缓存，全量重渲 |
| `--voice` / `--rate` / `--pitch` | `zh-CN-YunxiNeural` / `+8%` / `+0Hz` | 覆盖 meta.tts（也可写在 `meta.tts`） |
| `--fps 30` | 30 | 支持 24 / 25 / 30 / 60；每帧采样数 = 48000 / fps，必须整除 |
| `--no-check` | 关 | 跳过末尾机检（只出片） |

### 产物

| 文件 | 是什么 |
|---|---|
| `video.mp4` | 成片：h264 / yuv420p / 1920×1080 / 30fps，AAC 48k 双声道，loudnorm −16 LUFS、TP −1.5、LRA 11，`+faststart` |
| `manifest.json` | 时间线台账：`spec` / `tts` / `durationSec` / `frames` / `chapters[]`（区间）/ `beats[]`（startFrame、frames、animFrames、rmsDb、clip、caption、source） |
| `storyboard.json`、`facts.json` | 归一化后的输入副本（check 用它核对 manifest，产物自包含） |
| `frames/chapter-XX.jpg` | 每章一张从成片抽的关键帧（人眼核验口；`keyframes` 判据查它们含墨） |
| `build/layout.json` | 每条 beat 的 DOM 测量（字幕字数、溢出记录） |
| `build/clips/<id>.mp4` + `<id>.json` | 逐 beat 片段 + 缓存 sidecar（哈希 / frames / animFrames / span / overflow / caption） |
| `build/beats/<id>/anim/%04d.png`、`hold.png` | 入场动画窗口的逐帧 PNG + 定格帧（只存得下这些，其余帧由定格补） |
| `build/tts/`、`build/voice.wav`、`build/clips.txt` | core 的 TTS 内容寻址缓存（`.mp3/.json/.dur`）+ 按帧边界拼好的旁白 PCM 轨 + concat 列表 |

## Storyboard 契约

**`00-meta.json`**：`{ meta, chapters }`

```json
{
  "meta": {
    "slug": "tech-explainer-video-2026",
    "title": "没有一家还在每层用 Full Attention",
    "fps": 30, "width": 1920, "height": 1080,
    "tts": { "voice": "zh-CN-YunxiNeural", "rate": "+8%", "pitch": "+0Hz" }
  },
  "chapters": [{ "id": "ch1", "label": "两大开销" }, { "id": "ch2", "label": "怎样省" }]
}
```

**`NN-*.json`**：beat 数组，按文件名排序拼接。每条 beat：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✓ | `[a-z0-9][a-z0-9_-]{0,40}`，全局唯一；片段文件按它命名 |
| `chapter` | ✓ | 章节下标 `0..n-1`，或 `null`（**只能出现在第一章之前的开场段**）；必须单调不减 |
| `template` | ✓ | 20 个模板之一（见下表） |
| `say` | ✓ | 旁白文本（≤140 字）。口语、一句一个 beat；TTS 时长决定这个 beat 多长 |
| `caption` | — | 底部字幕（默认 = `say`；≤60 字，真实上限是 DOM 宽度：44px 单行约 41 个全角字）。建议写比 `say` 更浓缩的一行 |
| `kicker` | — | 左上角小标题（30px 橙字），通常是「章节内的段落名」 |
| `hold` | — | 旁白结束后多留的定格秒数（0.05–4.0，默认 0.45） |
| `data` | — | 喂给模板的画面数据（字段见下表；全部纯文本，无需转义） |
| `source` | — | 文本出处/时间戳（进 manifest，便于回查） |

**硬规则**（`normalizeStoryboard()` 在渲染前一次性全列出来，不把坏数据带进渲染）：

- 模板必须是 20 个之一；`id` 不重复；`say` 非空且 ≤140 字；`caption` ≤60 字；
- `chapter` 单调不减，`null` 不得出现在章节开始之后；≤12 章；**每章至少 1 条 beat**（由 build 检查）；
- 章节条固定 11–12 段的视觉宽度，别超 12 章。

**画面时长怎么来**（不用手填）：

```text
trim       = effectiveDur(words, probeDur, say) = min(probeDur, 末词 end + 0.2)     # core 的 TTS 词边界
baseFrames = ceil((trim + hold) * fps)
animFrames = ceil(span * fps)                     # span = WAAPI 动画的 max(delay + duration)，由舞台实测
frames     = max(baseFrames, animFrames + round(0.25 * fps))                       # 动画长于旁白时不裁动画
```

## 舞台：20 个模板与一套语义色

舞台是 `assets/template/stage.html`（1920×1080 固定画布，无需构建、离线单文件）；18 个 2D 动画模板
+ 2 个 three.js r188 的 3D 模板（`globe3d` / `tree3d`，three.js 已打成一个本地 IIFE 经典脚本
`assets/template/vendor/three.min.js`，`file://` 下直接 `<script src>` 加载，不走网络也不走 ES module）：
固定区 `#kicker`（左上 64,42）、`#stageWrap`（y 94–928，居中）、`#caption`（底部 44px 白字、nowrap、left/right 40）、
`#chapterbar`（底部 11 段等宽条：`done` 暗橙 / `now` 亮橙渐变 + 白字 / 未来 灰；开场段无激活）。
`window.STAGE = { setChapters(chapters), mount(beat, chapterIndex), seek(t), span(), measure() }`。
动画是 **WAAPI + 逐帧 seek**（`el.animate(KF, …)` → `pause()` → `currentTime = ms`），所以第 k 帧是确定性的，不依赖实时时钟。

| 模板 | 用来画什么 | `data` 关键字段 |
|---|---|---|
| `hero` | 大数字 / 大词 / 开场收尾金句 | `big` `size` `color` `title` `sub` `chips[]` `emoji` |
| `bullets` | 3–4 条要点（可高亮一条） | `title` `items[]{tag,text,color}` `note` `active` |
| `timeline` | 一条横轴 + 上下交错的事件胶囊 | `ticks[]` `items[]{tick,badge,name,side,color}` `top` `bottom` |
| `bookPages` | 一排页卡：哪些页被高亮/置灰/插旗/贴签 | `title` `count` `marks[]{from,to,kind:glow\|flag\|note\|dim,label,text,color,above}` `foot` |
| `quadrant` | 2×2 分类矩阵（带 x/y 轴标签） | `cells[4]{title,sub,color}` `xLabels[2]` `yLabels[2]` `active` `note` |
| `layers` | 逐层结构带（每行一串彩色格子，如 43 SWA + 9 global） | `rows[]{name,badge,note,layers\|seq+repeat\|blocks}` `legend[]{key,label,color}` `focus` `note` |
| `tokens` | 一排 token 块：范围高亮/置灰/加标签 | `title` `count` `marks[]{from,to,kind:flag\|glow\|dim,label,color,below}` `labels[]{at,text}` `legend` `note` |
| `blockGrid` | token × 头 / 专家的网格：哪些块被选中（Top-k / picks） | `cols` `rows[]{label,picks[],vals[],fillTo,fillColor,color}` `legend` `topNote` `note` |
| `steps` | 3–4 步流程卡（编号 + 箭头） | `steps[]{n,title,sub,color}` `active` `note` |
| `formula` | 数学公式行：`^{}` 上标、`_{}` 下标、`[c:color]…[/c]` 着色 | `lines[]{label,expr,color}` `size` `note` |
| `stats` | 数字卡（`kind:"cards"`）或条形图（`kind:"bars"`） | `kind` `items[]{value,label,sub,color}` / bars：`items[]{label,value,num,color}` `max` `note` |
| `table` | 对比表（可高亮一行、单元格着色） | `cols[]` `rows[][]`（或 `{cells,hi,color}`）`focusRow` `note` |
| `versus` | 左右对照两列（带水印词与脚注） | `left{title,sub,color,ghost,items}` `right{…}` `foot` |
| `flow` | 横向节点链 + 箭头（可标当前节点） | `nodes[]{label,sub,color}` `active` `note` |
| `loopLayers` | 循环层堆：一列 = 一组重复 N 次的层 | `blocks[]{label,times,count,color}` `note` |
| `paper` | 浅色纸面论文摘录卡（可加印章） | `tag` `title` `quote`（支持 `**粗体**`）`source` `stamp` `stampColor` `rotate` |
| `stateGrid` | 左：线性状态的块；右：矩阵状态 | `left{title,count,sub,color}` `right{title,size,sub,color}` `note` |
| `rank` | 2–3 列排名榜（每列 3 条，可高亮一条） | `cols[]{title,sub,items[]{name,hi,color},color}` `note` |
| `globe3d` | three.js 地球：地理点位 + 跨洲弧线（语系分布、传播路线、贸易/迁徙） | `title` `note` `focus`（大标签 marker 下标）`yaw` `tilt` `sweep` `dir` `span` `markers[]{lat,lon,label,sub,color,ring}` `arcs[]{from,to,color,width}` |
| `tree3d` | three.js 谱系树：一个根 → 3–4 枝 → 每枝 2–4 叶（语系、演化、继承、分类） | `title` `note` `focus` `sweep` `dir` `span` `root{label,sub,color}` `branches[]{label,sub,color,children[]{label,sub,color}}` |

**语义色**（`:root` 变量，模板用 `color:"orange"` 等名字引用）：`orange #FF9E2C`（主强调/数字）、
`blue #4F9CFF`、`green #3DDC97`、`purple #B08CFF`、`yellow #F6C453`、`sparse #FF8A3D`（Sparse 专色）、
`red #FF6B5E`（否定/不省）、`white`（中性）、`mute`（灰格）。
**整篇不换色表**：同一概念（如 SWA=绿、Linear=紫、Sparse=橙红）从第一张图到总结表保持同一个色。

**缓动**：`cubic-bezier(0.16, 1, 0.3, 1)`（ease-out 强尾），入参 `anim(type, delay)`，内置 7 种：
`rise / drop / left / right / pop / zoom / fade`（`bar` 是 `scale "0 1" → "1 1"`）。列表项按 0.11–0.14s 递进入场，
全 beat 的动画 span 通常 0.7–2.4s，远短于旁白，所以多数 beat 的后半段是定格帧。

3D 模板（`globe3d` / `tree3d`）和 2D 模板共用同一套逐帧 seek：动画由归一化时间 `t` 确定性求值（没有
rAF、没有 `Math.random`），单 canvas 单 renderer 复用，`mount` 时释放上一个场景；文字标签是 HTML overlay
（`camera.project` 定位 + 贪心防重叠，每帧现量 `offsetWidth/offsetHeight`），也带 `data-check` 参与溢出检测；
WebGL 不可用时自动换成 2D 列表 `gl3Fallback`。`yaw` 直接给地球的结束视角经度，`focus` 只决定哪个 marker 拿大点大标签。
舞台哈希把 `vendor/three.min.js` 也计入（换 vendor 会让全部 beat 的片段缓存失效）。3D 场景的 data 契约、参数与
使用时机见 [references/style-spec.md](references/style-spec.md) §6 末尾的 `globe3d` / `tree3d` 小节与 [references/narrative-craft.md](references/narrative-craft.md)。

完整字段 / 字号 / 间距 / 模板 DOM 结构的参考见 [references/style-spec.md](references/style-spec.md)。

## 机检 14 项

`check_video.mjs` 只读产物文件，每条判据有稳定 id（反向验证按 id 断言「哪个凿洞被哪条抓到」）：

| id | 判什么 |
|---|---|
| `manifest` | `manifest.json` 可解析、字段齐全、beats 非空 |
| `storyboard` | 产物内 `storyboard.json` 合法，且与 manifest 的 beat 顺序 / 字幕 / 模板 / 章节逐条一致 |
| `video` | `video.mp4` 存在且 >1KB |
| `spec` | ffprobe：h264 / 分辨率一致 / yuv420p / `avg_frame_rate` 容差 0.02 / `r_frame_rate` 精确 |
| `frames` | `nb_frames` = manifest.frames；视频流时长 ±0.07s；容器时长 ±0.1s |
| `audio` | aac / 48000Hz / 双声道 / 音画流时长差 ≤ 0.06s |
| `timeline` | beat 首尾相接、无洞无重叠、startFrame 连续、animFrames ≤ frames、累计帧 = manifest.frames |
| `chapters` | 章节区间 = beat 推导、单调不重叠、每章有 beat 且连续、开场 null 只能在最前 |
| `clips` | 每条 beat 的 `build/clips/<id>.mp4` 与 `hold.png` 都在 |
| `layout` | `build/layout.json` 覆盖全部 beat、字幕与 manifest 一致、≤60 字、无溢出 |
| `hold_ink` | 每条 beat 的 `hold.png` 舞台区含墨（`mean≥0.3 && std≥1.2`，不是黑帧） |
| `keyframes` | `frames/` 至少每章一张、都含墨 |
| `audio_beats` | 每条 beat 的 `rmsDb` 存在且 > −45（旁白不是静音） |
| `facts` | `facts.json` 每条 `{id,value,beats[],source}` 非空、id 不重复、引用的 beat 存在且旁白/字幕/kicker/画面数据里逐字出现 `value` |

**反向验证**：`check_video.mjs --self-test`（或 `pnpm exec tsx … --self-test`）在系统临时目录里合成一棵好树
（3 beat、ffmpeg testsrc2 + sine 生成真视频），先断言好数据 **PASS 14/14**，再逐个凿洞（删 manifest / 改 id /
删视频 / 改 fps / 删帧 / 改音频时长 / 时间线留洞 / 章节倒序 / 删片段 / 字幕溢出 / hold 换黑帧 / 删关键帧 /
旁白静音 / facts 无来源 / facts 值对不上 / facts 缺 beat …）每个都必须**恰好**被对应 id 的判据抓到。
第一条断言必须是「好数据放行」——门禁崩溃或误伤都是 FAIL。

## 前置输入契约

| # | 必须明确 | 缺了会怎样 |
|---|---|---|
| 1 | **storyboard**（章节 + 每条 beat 的 `say` / `caption` / `template` / `data`） | `normalizeStoryboard` 列出全部错误后退出 2，不出片 |
| 2 | **facts.json**（关键数字台账：`[{id,value,beats,source}]`） | 机检 `facts` 判据 FAIL（这是**必检项**：没有台账 = 数字没出处，产物不算过） |
| 3 | **输出目录** `--out` | 默认 `examples/<slug>`；目录可已存在（增量缓存复用），不会删除旧产物之外的任何东西 |
| 4 | **外部程序**：浏览器（Playwright 驱动）、编码器、探测工具 | 走 `packages/core/src/platform.ts` 的 `platform.browserPath()/ffmpeg()/ffprobe()`；缺任一 → 退出 2，不写死路径 |
| 5 | **授权边界** | 只写本地文件；不联网上传、不调视频生成、不消耗额度；话术与发布词转 `publish-copy`，发布执行转 `multilingual-video-publishing` |

## 从 0 到成片的顺序（写作纪律）

0. **先读 [references/narrative-craft.md](references/narrative-craft.md)**：事实是地基，在它之上只做加法叠三层——**脉络性**（一条主线串起全篇、前后有因果、收尾回扣开场）、**趣味性**（反差 / 悬念 / 一个记得住的类比）、**实例性**（至少一个具体到能被复述的例子：一个词、一次翻译、一个地名、一串后缀）。不为故事改数字；每加一个新数字，同步进 `facts.json`。**硬纪律：严禁任何存在甚至疑似 AI 味的脚本（`say` / `caption` / `kicker` / `title`），必须是日常说话的方式**——见 `narrative-craft.md` §0.5（禁「不是……而是……」「你以为……偏偏相反」「画上句号 / 踏上旅程 / 魔法 / 震撼」等套话与排比口号；出声读一遍不像朋友聊天就打回重写）；
1. **先定章节表**（≤12 章，每章 4–12 条 beat，章节标签 ≤6 个汉字以放进 11 段等宽条）；章节名尽量写成读者会记住的那句判断，而不是中性名词（「切一拍」优于「音节文字」）；
2. **先写 `say` 再挑模板**：一条 `say` 只讲一件事、带一个数字或一个判断；`caption` 是它能上屏的浓缩版（把 `say` 里的口语词换掉，数字保留）；开头 3 条内抛出「钩子问题」，每条尽量落在具体人/事上；
3. **每个数字进 `facts.json`**：`value` 必须逐字出现在引用 beat 的 `say` 或 `caption` 或 `data` 的 JSON 文本里；`source` 写时间戳/出处；
4. **色表先定**：一个概念一个颜色，整篇复用（详见 style-spec）；
5. **3D 只在节骨眼上用**：要展示「空间分布 / 传播路线」用 `globe3d`（全片 1–2 次），要展示「共同祖先 → 多枝」用 `tree3d`（全片 1–2 次）；其他 beat 仍走 2D——3D 是重音，不是底噪；
6. **干测**：`normalizeStoryboard` 过、`STAGE.measure()` 零溢出（build 跑起来也会在 `layout` 判据拦）；
7. **正式出片** → 看机检报告 → **人眼抽帧**（`frames/chapter-*.jpg` + `build/beats/<id>/hold.png`，3D beat 必须逐张看标签是否重叠/淡出）→ 改 → 增量重渲。

踩坑与实测（含源片拆解、时间线、缓存命中、耗时）见 [references/production-playbook.md](references/production-playbook.md)。

## 外部 Google 服务与优雅降级（可选增强，不卡主干）

主干管线默认零外部付费 API 也能独立出片。涉及电影级视觉、配乐或稿件复核时，遵循「**Google 服务可用优先用，不可用立即按表降级，绝不把整条产线卡死**」原则（实测：Google AI Pro 网页端额度 ≠ AI Studio API Key 付费额度，Free Tier key 生图常见 `limit: 0`，内置生图亦可能 `HTTP 503 No capacity`）：

| 能力 | 首选（Google 服务可用） | 常见不可用信号 | 替代 / 降级路径（不阻断出片） |
|---|---|---|---|
| **首帧图 / 概念底图** | **Nano Banana**（内置 `image-generator` 或 `nano-banana-pro` API `gemini-nano-banana-3`） | 内置并发易 `HTTP 503 No capacity`（间歇余量，且输出为 **`.jpg`**）；Free Tier key 报 `HTTP 429 (limit: 0)` | **必须单张串行、遇错止损不盲重试**；素材探测同时兼容 `.png/.jpg`；缺图落盘 `FLOW_PROMPTS.md` 由 **Google AI Pro 网页端**补图 → 再缺直接降级为 **Three.js 3D 程序化场景** |
| **电影感动态空镜** | **Google Flow**（Veo，AI Pro 网页端，用首帧图驱动 6–8s 静音片段） | 无 CLI 自动化接口 / 额度不足 / 暂未生成 | 有 `assets/flow/<plate>.mp4` 自动优先叠入；无文件降级为 **Nano Banana 静帧 + Ken Burns 慢推** → 再降级为 **Three.js 3D 舞台** |
| **BGM 纯器乐底床** | **Lyria**（`feuille bgm gen --provider lyria`，需 `.env` `GEMINI_API_KEY` + 支持地区） | 无 `.env` / 地区围栏 / 静默退出无文件 | 降级为 **`bgm-bed` 离线 `local` 合成器乐床**（`--provider local --target-under-db 22`；注意边车文件名为 **`<audio>.wav.json`**） |
| **稿件校对 / 资料补充** | **Gemini Omni Flash / Gemini Notebook** | 无 API Key / 网络不通 | 降级为本地 `narrative-craft.md` §0.5 零 AI 味正则扫描 + `facts.json` 逐字对账 + 人工通读 |
| **TTS 旁白** | `edge-tts` 多音色（`personas/voice.md` 在册快照，并发 2 + 退避重试） | 并发高触发 `NoAudioReceived` 限流 | 降并发至 2 + 5 次指数退避重试 + 350ms 节流；仍失败则**显式报错中止**（禁止静音假通过） |

> 凭据一律放仓库根 `.env`（已被 `.gitignore` 排除），探测/日志严禁回显明文密钥。**视觉降级 ≠ 质量放水**：任何外部素材缺失都必须显式标注状态，并保持最终成片通过规格、音画同步、零溢出与关键帧抽查。

## 边界

**只做「HTML 舞台 + TTS 旁白」的图解解说成片**（横屏 16:9，纯黑底，无实拍、无转场、无 BGM）；
画面以 2D 动画模板为主，需要空间/传播/谱系关系时可挂 three.js 的 `globe3d` / `tree3d`（WebGL 不可用时自动退回 2D 列表）。

**不做 / 转交**：

- 实拍母版（视频生成、选线、额度估算）→ `video-generation`
- 实拍母版 + 字幕 + 旁白 + 封面 → `multilingual-video-poetry`
- 单卡片逐词高亮跟读视频 → `karaoke-video`
- 多幕评书（人物立绘 + 分幕）→ `storyteller-video`
- 乐谱 / 和弦 / 录音导赏视频 → `music-annotate-video`
- 配 BGM 床 / 定床位（本管线默认无 BGM；源片也没有）→ `bgm-bed`
- 发布文案 / 平台标题 → `publish-copy`
- 真的上传发布、建合集 → `multilingual-video-publishing`
- 一页海报 / 字体子集 / 逐字着色 → `one-page-poster`

## 代码归属

拥有模块：（无）

本 skill 是**纯说明书 + skill 内脚本**（`scripts/*.mjs` + `assets/template/stage.html`），不拥有任何 `packages/` 模块：
旁白合成与时长裁剪消费 core 的 TTS（`core.tts`）、外部程序解析消费 `core.platform`，不另写第二份。
事实源见 `ownership.json`，由 @feuille/gate 的 vitest 门禁（`pnpm verify`）与本段双向机检。

## 跨题材验证（五支新片）

模板与流程不是只为「AI 技术盘点」一种题材设计的。仓库里另有五支不同题材的新片，输入归档在 `assets/cross-topic/<slug>/`（单文件 `storyboard.json` + 同目录 `facts.json`，随 skill 入库），产物落 `examples/<slug>/`：

| slug | 题材 | beats / 章 / 字数 | 成片（时长 / 帧 / 体积） | 机检 |
|---|---|---|---|---|
| `ts-bun-explainer` | 语言原理（TypeScript 类型擦除 × Bun 运行链路） | 33 / 8 / 1505 | 239.6 s / 7187 帧 / 15.41 MB | 14/14 |
| `ide-cli-ade` | 工具史（IDE → CLI → ADE） | 33 / 8 / 1599 | 272.1 s / 8163 帧 / 16.16 MB | 14/14 |
| `ww1-1914-1918` | 历史叙事（一战起因、经过、结果） | 36 / 9 / 2190 | 388.5 s / 11655 帧 / 24.08 MB | 14/14 |
| `writing-systems-12` | 语言科普（12 种文字：语系脉络 → 三把尺子 → 汉字 / 假名 / 谚文 / 方向谱系），`globe3d` + `tree3d` | 36 / 10 / 2710 | 503.2 s / 15095 帧 / 31.71 MB | 14/14 |
| `language-classification` | 语言科普（人类语言的分类：四把尺子 语系 · 形态 · 语序 · 接触），`globe3d` + `tree3d` | 35 / 10 / 2866 | 552.0 s / 16560 帧 / 32.87 MB | 14/14 |

五支都出片、机检 14/14、`hold.png` 逐张人眼复核（前三支 33 + 33 + 36 = 102 张；本轮重写版 writing-systems-12 36 张 + language-classification 35 张，合计 173 张）。题材跨度验证了：单文件 storyboard 用到 36 beats / 10 章仍可用；`facts.json` 同样能锚定年份/日期/大数字（转述类来源标「要点转述」，不写假引文）；非拉丁文字（阿拉伯 / 希伯来 / 天城 / 泰 / 藏 / 吉兹 / 谚文）由字体栈里显式列出的本机脚本字体（Segoe UI / Microsoft YaHei UI / Malgun Gothic / Nirmala UI / Leelawadee UI / Microsoft Himalaya / Ebrima，实测命中表见 style-spec §3.2）在 `table` / `hero` / `bullets` / `timeline` 里都正常渲染，组合字符（harakat / niqqud）不散架；查出的 2D 模板缺陷是 `versus` 的 `ghost` 写汉字会竖排折行 → 已修（见 playbook 第 8 节第 8 行 + P13）。写非拉丁题材的旁白时别把外文字形塞进 `say`（TTS 读不了），字形放 `data` / `caption`、旁白用口语描述（见 playbook P14）。

后两支是按 [references/narrative-craft.md](references/narrative-craft.md) 写的示范片（改前/改后对照见该文件 §5）：主线一句话、每章一个可拆的实例、收尾回扣开场；分别用 `globe3d` 做传播/分布地图、`tree3d` 做共同祖先的谱系树（各 1 个 beat）。3D 模板在初稿上各暴露过一处缺陷（标签压叠 / `focus` 决定视角导致其他标签淡出），修法见 playbook P16。

## 已知缺口（如实记录）

- **无 BGM**：源片只有旁白；要底床转 `bgm-bed`，床位压法不在本 skill。
- **只支持横屏 1920×1080**：模板像素坐标按 1920 宽写的，竖屏 9:16 未适配。
- **没有转场**：beats 之间硬切（与源片一致）；没有片头/片尾动画。
- **模板边界**：没有折线/柱状趋势图（只有 `stats bars` 横向条形）、没有真图/截图（`paper` 只做文本摘录卡）、没有数学排版引擎（`formula` 只支持 `^{}` `_{}` 与着色）。
- **3D 只有 `globe3d` 与 `tree3d` 两个模板**：three.js r188 本地 vendor（单一 IIFE 经典脚本，761 KB，MIT）；没有 OBJ/GLTF 导入；没有引入 Babylon.js（更重，且本机 headless 环境未实测）；3D 标签是 HTML overlay（`camera.project` + 贪心防重叠），不是 3D 文字；WebGL 不可用时退化为 2D 列表 `gl3Fallback`（不报错，但也不立体）；3D 场景走 CPU 光栅（探针页在 `--disable-gpu` 下实测 1920×834 绘制约 2.9ms/帧、截图约 121ms/帧），3D `span` 2.6–2.8s 比 2D 均值长、帧数更多，所以全片只放 1–2 个。
- **字体依赖本机（Windows 自带）**：字体栈（`--sans:` / `--serif:`）只列 Windows 10/11 中文版自带 + 跨平台常见字体，不打包字体文件；本机实测命中表见 style-spec §3.2。macOS / Linux 缺的族自动跳过、落到本机回退；要写日文为主的片子得把 `Yu Gothic UI` 提到 `Microsoft YaHei UI` 之前（见 style-spec §3.2 纪律 5）。
- **`layout` 机检只量带 `data-check` 的元素**：`#caption`、`#kicker`、`hero` 的 big/title/sub、`bullets/bookPages/tokens` 的标题等；`formula/table/steps/flow/loopLayers/versus/rank/stats` 的宽内容靠 `measure()` 不覆盖 → 必须人眼抽帧。
- **字幕字数 60 是粗闸**：44px 单行约 41 个全角字；混排拉丁/数字更窄。真实约束是 DOM 宽度（`measure()` 的 `caption` 溢出），normalize 的字数上限只防明显失控。
- **章节条最多 12 段**、标签要短（≤6 个汉字）；`> 12` 直接 normalize 报错。
- **TTS 依赖 edge-tts 网络服务**（`core.tts` 的协议实现）；离线或服务不可用 → `synthCached` 抛错，无离线回退。
- **`--only` 只做调试**：未列出的 beat 必须已有缓存片段与 sidecar，否则报错。
- **帧率限定 24/25/30/60**：每帧 48000/fps 个采样，必须整除；`fps=24` 时 `span→帧` 的粒度更粗（1 帧 = 41.7ms）。

## References

- [references/narrative-craft.md](references/narrative-craft.md) — 叙事规范：事实地基、零 AI 味铁律（§0.5 日常说话与禁用句式）、脉络/趣味/实例、3D 用法、发布前人工检查
- [references/style-spec.md](references/style-spec.md) — 视觉规范：色板 / 字号 / 间距 / 固定区几何 / 20 个模板（含 `globe3d` / `tree3d`）的字段与 DOM / 动画与缓动 / 字幕与章节条规格
- [references/production-playbook.md](references/production-playbook.md) — 从源片拆解到成片的工作流与踩坑：选题 → 章节 → 讲稿 → storyboard 写法 → facts → 构建 → 机检 → 抽帧复核 → 增量迭代
- [assets/example/README.md](assets/example/README.md) — 正式演示项目（79 beats / 11 章）：页目录、章节表、数据约定
- [assets/template/stage.html](assets/template/stage.html) — 舞台模板（20 个模板 + `window.STAGE`）；3D 用的 three.js r188 在 `assets/template/vendor/three.min.js`
- [assets/template/storyboard.json](assets/template/storyboard.json) + [assets/template/facts.json](assets/template/facts.json) — 最小可跑示例（3 beats，写完即用）
- [assets/cross-topic/README.md](assets/cross-topic/README.md) — 跨题材验证的五支新片（语言原理 / 工具史 / 历史叙事 / 文字科普 × 2）：`assets/cross-topic/<slug>/` 存 `storyboard.json` + `facts.json`，成片在 `examples/<slug>/`
