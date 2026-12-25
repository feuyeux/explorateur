# 生产手册（production-playbook）

从**一条参考片**到**一支自己的成片**的完整工作流、实测数据与踩坑实录。
命令与接口的权威清单在 [../SKILL.md](../SKILL.md)，像素/色板/模板字段在 [style-spec.md](style-spec.md)；
本文件回答的是「按什么顺序做、每一步看什么数字、哪里会翻车」。

## 0. 八步总览

```text
① 拆源片        下载 → 转录 → 抽帧 → 量电平：拿到节奏/体量/视觉/音频四类事实
② 定章节表      ≤12 章 + 开场段；先写章节标签（≤6 汉字），再分配 beat
③ 写稿          say（口语）/ caption（上屏）/ kicker / hold；一条一个判断
④ 写 storyboard 挑模板（20 选 1，含两个 3D）→ data；目录形态按章分文件
⑤ 写 facts.json 每个关键数字一行，value 必须逐字出现在引用 beat 里
⑥ 干测 + 出片   normalize → STAGE.measure → build_video.mjs → check_video 14 条
⑦ 人眼抽帧      79 张 hold.png 拼图过一遍 + 每章关键帧；修舞台缺陷
⑧ 增量收口      改了舞台就全量重渲一次；改了 beat 只重渲那几条
```

## 1. 拆源片：先量出六件事，再决定做什么

参考片是 `https://www.youtube.com/watch?v=0Gu49i0iL3k`（gdymind《年终盘点：半小时深挖26年9大开源模型》）。
实测拆解全文在 `examples/tech-explainer-video-2026/01-source-analysis.md`，这里只留方法与本片用到的数字。

**做法**：`yt-dlp -f 137+140 --merge-output-format mp4` 拿 1080p 画面 + 音频 → 抽单声道 MP3 分段转录
（`mcode-tools connector call connector__matrix__listen_audio`）→ 逐秒抽帧拼图看版式 → `loudnorm` 印量音频电平。

**必须量出来的六件事**：

| # | 量什么 | 本片实测 | 决定什么 |
|---|---|---|---|
| 1 | 时长与语速 | 36:56.8；417 条字幕；≈432 字符/分钟；单条字幕均 5.3 s | 自己的片要多长、每条 beat 多说少字 |
| 2 | 章节切分 | 11 章（底部章节条像素切换点与讲稿对齐，误差 ≤0.5 s） | 自己的章节数（≤12）与顺序 |
| 3 | 讲稿体量 | ≈15,956 字符（汉字 7,876 + 英文/数字 token 1,030 + 标点） | 压缩比例：浓缩重写还是逐句译 |
| 4 | 画面规格与版式 | 1920×1080 / 30 fps / H.264；纯黑底；固定区：左上小标题、底部单行字幕、底部等宽章节条 | 画布尺寸、字幕行数（单行硬切） |
| 5 | 配色与视觉语汇 | 语义色（橙强调 / 蓝 / 绿 / 紫 / 黄 / 红）；表达单元共 20 类（大数字、要点、时间线、页卡、2×2、层带、token 块、网格、步骤、公式、数字卡、表、对照、流程、循环层、论文卡、状态块、排行，外加 three.js 的 3D 地球与 3D 谱系树） | 模板清单 |
| 6 | 音频 | 单旁白轨；无连续 BGM（静音窗均值 −62 dBFS）；整片 −25.8 LUFS | 不做 BGM；loudnorm 目标对齐到广播 −16 LUFS |

**这一步的坑**：源片没有字幕轨（`--list-subs` 为空），章节切换靠像素检测 — 别信视频描述里的时间戳，
描述里连章节都没有。像素检测只认「底部章节条当前段的高亮色」，取连续亮色段的中点即可。

## 2. 定章节表：先章节，后 beat

规则：

- **≤12 章**（章节条 11–12 段等宽，每段约 160 px；标签超过 6 个汉字必挤出）。
- **开场段 `chapter: null`** 只允许出现在第一章之前；它让章节条整条保持「未到」的灰色态。
- 一条 `null` 开场 + N 个章节；**每章至少 1 条 beat**（build 检查）。
- 章节标签写短名，不写句子。本片第 5 章标签本义是 `Sparse / Compressed`，11 段等宽条每段约 160 px 放不下，主动截成 `Sparse / Com…` 写进 `00-meta.json`。

本片实际分布（`storyboardStats` 口径：79 beats / 11 章 / 4351 字）：

| 文件 | beat 区间 | 条数 | chapter | 章节标签 |
|---|---|---|---|---|
| `01-intro.json` | b001–b006 | 6 | `null` | （开场：三个钩子数字 + 四个问题） |
| `02-cost.json` | b007–b013 | 7 | 0 | 两大开销 |
| `03-how.json` | b014–b020 | 7 | 1 | 怎样省 |
| `04-swa.json` | b021–b029 | 9 | 2 | Sliding Window |
| `05-linear.json` | b030–b046 | 17 | 3 | Linear |
| `06-sparse.json` | b047–b053 | 7 | 4 | Sparse / Com… |
| `07-minimax.json` | b054–b058 | 5 | 5 | MiniMax |
| `08-compare.json` | b059–b060 | 2 | 6 | 横向对比 |
| `09-china-us.json` | b061–b065 | 5 | 7 | 中美分化 |
| `10-moe.json` | b066–b071 | 6 | 8 | MoE |
| `11-depth.json` | b072–b075 | 4 | 9 | 深度 |
| `12-conclusion.json` | b076–b079 | 4 | 10 | 结论 |

参考比例：本片 6 条开场 + 每章 2–17 条；beat 均 8.62 s（681.0 s / 79）。
源片是一个 13 分钟的 Linear 章节压出 17 条 beat —— **讲得越细的章节 beat 越多**，不是平均分。

## 3. 写稿纪律

> 本节只管「句子怎么说得像口语」；**写什么、按什么顺序说**看 [narrative-craft.md](narrative-craft.md)——事实是地基，在它之上只做加法叠三层：脉络性（一条主线 + 因果 + 收尾回扣）、趣味性（反差 / 悬念 / 类比）、实例性（一个具体到能被复述的例子）。**不为故事改数字**；新增数字一律补进 `facts.json`。

**三层在稿子里的最小落法**（写完逐条自查）

- **钩子（前 3 条 beat）**：用一个读者会愣一下的问题开场（「七千种语言，凭什么塞进几个抽屉？」），别用「今天我们来讲……」。开场 `hero` 放最大的那个反差数字，而不是中性标题。
- **主线（每章开头一句话）**：章节标题写成读者会记住的那句判断（「切一拍」而不是「音节文字」）；每章第一条 beat 明确「这一章解决什么问题」，最后一条收束成可复述的一句。
- **实例（每章至少一处）**：抽象断言后面必须跟一个具体现场——一个词（*ev → evler → evlerimiz → evlerimizde*）、一次翻译（茶：chai 走陆路、tea 走海路）、一个地名、一个人名（William Jones 1786）。
- **回扣（最后 2–3 条 beat）**：`bullets` 三句话 + `hero` 回到开场那个问题，用同一个数字/同一组 chips 收口。
- **3D 落点**：讲「在哪儿 / 从哪儿传到哪儿」用 `globe3d`，讲「同一个祖先分出哪几枝」用 `tree3d`；全片各 1–2 次，其他 beat 留 2D。

**`say`（旁白）**

- **零 AI 味铁律**：禁止存在甚至疑似 AI 味的句式（详见 `narrative-craft.md` §0.5）。写完出声念一遍，必须像平时聊天时随口说出来的话；凡带「不是……而是……」「你以为……偏偏相反」、排比口号、浮夸隐喻、强行升华收尾的，一律打回重写。
- 一条只讲一件事，带一个数字或一个判断；口语，念得出来。
- 数字写「念法」：「两万零四百二十九帧」；上屏由 `caption` / `data` 写阿拉伯数字 `20429`。
- 上限 140 字（`normalizeStoryboard` 硬闸）。本片均值 ≈ 55 字/beat。
- 语速校准：`zh-CN-YunxiNeural` + rate `+8%` 下，本片 4351 字 / 681 s ≈ **6.4 字/秒**（含点号停顿）。
  想估一条 beat 多长：字数 ÷ 6.4 + `hold`。

**`caption`（底部字幕）**

- 比 `say` 更浓缩的一行（把口语词换成书面词，数字保持一致）。
- 44 px 字号、单行硬切、不换行：`#caption` 左右各留 40 px，1840 px 实际约放 **41 个全角字**；
  拉丁字母和数字更窄。`normalizeStoryboard` 的 60 字只是粗闸，**真闸是 DOM 宽度**（`measure()` 的 `overflow` → 机检 `layout` FAIL）。
- 建议写成 `xxxx：xxxx` 或 `数字 = 数字` 的短断言，和 `say` 不必逐字相同（机检 `storyboard` 判据只核产物与 manifest 一致，不核 caption = say）。

**`kicker`（左上 30 px 橙字）**

- 章节内的段落名（「怎么省」「代价」「对比」），每个 beat 一个；不要写句子。

**`hold`**

- 旁白结束后多留的定格，默认 0.45 s，范围 0.05–4.0。
- 全场实测 `span`（入场动画长度）0.66–2.40 s、均值 1.19 s；动画完成后到旁白结束都是定格帧。想留余味才把 `hold` 调大。

**一条 beat 的时间是怎么算出来的**（不用手填）：

```text
trim       = effectiveDur(words, probeDur, say) = min(probeDur, 末词 end + 0.2)
baseFrames = ceil((trim + hold) * fps)
animFrames = ceil(span * fps)                                # 舞台 WAAPI 实测
frames     = max(baseFrames, animFrames + round(0.25 * fps))
```

改了 `say` 的标点/停顿会改变 TTS 与帧数，所以 **`say` 定了再写 caption 和 data**。

## 4. 写 storyboard：先 `say`，再挑模板，最后填 `data`

### 4.1 目录形态

```text
storyboard/
├── 00-meta.json      { meta, chapters }
├── 01-intro.json     [beat, beat, …]   ← 注意是数组本身，不是 { beats: [] }
├── 02-cost.json      [beat, …]
└── …
```

- 文件名按字典序拼接（两位数字前缀）；`NN-meta.json` 只在找 meta 时用，不参与拼接。
- 单文件形态 `{ meta, chapters, beats }` 适合 ≤20 条的小片（见 `assets/template/storyboard.json`）。
  **实测可放宽**：五支新片（33 / 33 / 36 / 36 / 35 beats，8–10 章）都用单文件形态，源归档在 `assets/cross-topic/<slug>/storyboard.json` + 同目录 `facts.json`，
  输出 `--out examples/<slug>`；源与产物分放两处，`--storyboard` 指到 `assets/cross-topic/<slug>/storyboard.json` 即可，不用建 `NN-*.json` 目录。
- `facts.json` 自动查找顺序：目录形态先找 `<storyboard 目录>/facts.json`，再找上一级；文件形态找同目录。找不到用 `--facts` 指定。

### 4.2 模板选择速查（语义 → 模板）

| 你要讲的话 | 模板 | 关键字段 |
|---|---|---|
| 抛一个大数字 / 一句金句 | `hero` | `big` `size` `color` `title` `sub` `chips[]` |
| 3–4 条并列要点（高亮一条） | `bullets` | `title` `items[]{tag,text,color}` `active` `note` |
| 一串按时间/版本推进的事 | `timeline` | `ticks[]` `items[]{tick,badge,name,side,color}` |
| 「整本翻 vs 只看几页」的页卡比喻 | `bookPages` | `title` `count` `marks[]{from,to,kind,label}` `foot` |
| 2×2 分类 | `quadrant` | `cells[4]` `xLabels[2]` `yLabels[2]` `active` |
| 逐层结构带（43 SWA + 9 global） | `layers` | `rows[]{name,badge,note,layers\|seq+repeat\|blocks}` `legend` `focus` |
| 一排 token：哪些看、哪些丢 | `tokens` | `title` `count` `marks[]{from,to,kind,label}` `labels[]` |
| token × 头/专家的选择网格 | `blockGrid` | `cols` `rows[]{label,picks[],vals[]}` |
| 3–4 步流程 | `steps` | `steps[]{n,title,sub,color}` `active` |
| 公式 / 递推式 | `formula` | `lines[]{label,expr,color}`（`^{}` `_{}` `[c:color]…[/c]`） |
| 几个数字卡 / 横向条形 | `stats` | `kind:"cards"` `items[]{value,label,sub,color}`；`kind:"bars"` + `max` |
| 年度大表 / 对比矩阵 | `table` | `cols[]` `rows[][]` 或 `{cells,hi,color}` `focusRow` |
| 左右两派对照（带水印词） | `versus` | `left{title,sub,color,ghost,items}` `right{…}` `foot` |
| 一条横向流程 + 当前节点 | `flow` | `nodes[]{label,sub,color}` `active` |
| 循环/重复的层（looped transformer） | `loopLayers` | `blocks[]{label,times,count,color}` |
| 引论文原句（浅纸卡 + 印章） | `paper` | `tag` `title` `quote`（`**粗体**`）`source` `stamp` `stampColor` `rotate` |
| 「线性状态块 vs 矩阵状态」 | `stateGrid` | `left{title,count,sub,color}` `right{title,size,sub,color}` |
| 2–3 列排行 / 名单 | `rank` | `cols[]{title,sub,items[]{name,hi,color}}` |
| 地理分布 / 传播路线（「在哪儿、传了多远」） | `globe3d` | `title` `note` `focus` `yaw` `tilt` `sweep` `span` `markers[]{lat,lon,label,sub,color,ring}` `arcs[]{from,to,color}` |
| 共同祖先分出的几枝（「谁是亲戚」） | `tree3d` | `title` `note` `focus` `sweep` `span` `root{label,sub,color}` `branches[]{label,sub,color,children[]{label,sub,color}}` |

### 4.3 色表先定，全篇不改

`:root` 里只有 9 个名字可用：`orange`（主强调 / 数字）、`blue`、`green`、`purple`、`yellow`、
`sparse`（Sparse 专色 #FF8A3D）、`red`（否定 / 代价）、`white`、`mute`（灰格）。
本片约定：**orange 主强调 / blue Full / green SWA / purple Linear / yellow Compressed / sparse Sparse / red 代价与否定**。
第一张图定下的对应关系，最后一张总结表必须还是同一套 —— 观众靠颜色认概念。

### 4.4 写完的硬规则（`normalizeStoryboard` 一次性全报）

- `template` ∈ 20 个之一；`id` 匹配 `^[a-z0-9][a-z0-9_-]{0,40}$` 且全局唯一
- `say` 非空 ≤140 字；`caption`（缺省 = `say`）≤60 字
- `chapter` 整数 `0..n-1` 或 `null`；**单调不减**；`null` 只能在章节开始之前；章节 ≤12
- `hold` ∈ [0.05, 4.0]；`data` 必须是对象；`meta.fps` ∈ [1, 60]

## 5. 写 facts.json：数字台账

```json
[
  { "id": "frames", "value": "20429", "beats": ["b076"], "source": "成片实测 20429 帧 · manifest.json" }
]
```

- 字段：`id`（唯一）、`value`（**要逐字出现在引用 beat 的 `say` / `caption` / `kicker` / `data` 里**）、`beats[]`（≥1 个存在的 id）、`source`（时间戳/出处，非空）。
- `value` 写**上屏写法**：写 `20429`，不要写 `两万零四百二十九`；写 `681 s` 就保证某个引用 beat 的 `data` 或 `caption` 里真的有 `681 s`（`data` 按 JSON 文本匹配）。
- 机检 `facts` 判据：缺文件、缺 source、值对不上、引用不存在的 beat —— 每条都 FAIL。
- 为什么必检：旁白里的数字是这支片子最容易被质疑的东西；台账把「数字 → beat → 出处」锁在一起。

## 6. 干测 → 出片

```bash
# 仓库根；先 pnpm install。Playwright 走 packages/publish 的可选依赖，浏览器与编码/探测工具走 core 的 platform 解析
pnpm exec tsx skills/tech-explainer-video/scripts/build_video.mjs \
  --storyboard skills/tech-explainer-video/assets/example/storyboard \
  --out examples/tech-explainer-video-2026
```

要读的日志（括号里是本片 79 beats 全量的实测）：

| 行 | 含义 | 本片实测 |
|---|---|---|
| `[normalize] N beats / M chapters / K 字` | 校验通过；不合格会列出全部错误后 **退出码 2** | 79 / 11 / 4351 |
| `[tts] 79 新合成（54.3s）` / `79 命中` | edge-tts 内容寻址缓存（文本+音色+语速+音调） | 首次 54–71 s，重跑 0 |
| `[stage] 渲染 N 条 / 复用 M 条（…s）` | 逐 beat 挂载 → `measure()` → seek 截 anim 帧 + 1 张 `hold.png` → 编码片段 | 全量 79/0，292–301 s（≈3.7 s/beat；有别的进程抢 CPU 时偏慢） |
| `[audio] 20429 帧 / 680.97s（6.4s）` | 79 段 mp3 → 48k 单声道 PCM → 按 `startFrame` 拼总轨 → `voice.wav` | 20 429 帧 / 681.0 s |
| `[mux] 17.3s` | concat demuxer 视频流 `-c:v copy` + `loudnorm I=-16:TP=-1.5:LRA=11` AAC 160k 48k 双声道 + `+faststart` | 16–20 s |
| 机检表 14 行 | 全部 `✔` 才继续；任一 `✘` → 退出码 1 | 14/14 |
| `[done] … 41.70 MB / 681.0s / 20429 帧` | 成片落盘 | 41.7 MB |

**耗时预算**（Windows 本机，79 beats）：TTS 54–71 s（仅首次；命中缓存 0.0 s）+ 舞台 292–301 s + 旁白轨 6.4 s + 混流 16–20 s + 机检约 10 s ≈ **6.2 分钟**。

**想先看排版再合成**：没有独立的干测脚本时，先用 3-beat 的 `assets/template/storyboard.json` 出一次片验证舞台与流程，再写长稿。
实测（2026-12-24）：TTS 3.3 s + 渲染 14.6 s + 混流 0.9 s ≈ 20 s，成片 16.8 s / 504 帧 / 14-14 PASS。

**全量探针（不合成、不渲染，先看排版）**：临时脚本读 `storyboard.json` → `normalizeStoryboard` →
Playwright 直接 `goto stage.html`，对每条 beat 做 `STAGE.setChapters` → `STAGE.mount(beat, chapter)` →
`STAGE.measure()` → `STAGE.seek(span + 0.05)` → `screenshot`（`createRequire(join(ROOT,'packages/publish/package.json'))('playwright')`
+ `platform.browserPath()`）。实测 35 beats 约 40 s，先拿到「0 溢出 + 35 张 hold 帧」，再决定要不要花几分钟跑 TTS + 渲染。
对非拉丁文字（阿拉伯 / 希伯来 / 天城 / 泰 / 藏 / 吉兹 / 谚文）尤其值得——tofu、组合字符散架、RTL 走样在探针阶段就能看出来。
**确认「实际用了哪个本机字体」**：探针里插一个 CDP 会话（`page.context().newCDPSession(page)` → `DOM.enable` / `CSS.enable` →
`DOM.querySelector('.hero-big')` → `CSS.getPlatformFontsForNode`），返回该节点真正命中的 `familyName` 与 `glyphCount`。
这是查字体栈/回退的唯一硬证据（2026-12-25 靠它发现隐式回退把泰文落到 Tahoma，以及 `Segoe UI Historic` 会抢 U+064E 字形）。
注意 `measure()` 的盲区仍在（P11）：探针给的 0 溢出不等于排版没问题，截图还是要逐张看。

## 7. 机检红了怎么读

`check_video.mjs <outDir>` 只读产物文件；14 条判据的 id 稳定（详见 SKILL.md「机检 14 项」）。
最常见的红与改法：

| 红掉的 id | 先看哪里 | 常见原因 |
|---|---|---|
| `manifest` / `storyboard` | 是否手工改过 `manifest.json` | 不要手改产物；改 storyboard 重跑 |
| `spec` / `frames` / `audio` | `--fps` 与产物规格；是否换过编码器 | fps 与 manifest 不一致；容器时长对不上 |
| `timeline` / `chapters` | `build/clips.txt` 与 manifest | `--only` 缺缓存时先修缓存（现在会直接报错） |
| `clips` | `build/clips/<id>.mp4` 与 `hold.png` | 只跑了 `--no-check` 的半截构建 |
| `layout` | `build/layout.json` 的 `overflow[]` | 字幕超宽 / 标题超宽 → 改短 caption 或换更短的 data 文案 |
| `hold_ink` / `keyframes` | 对应图片是否是黑帧 | 模板数据为空（`data:{}`）、`paper` 空引文等 |
| `audio_beats` | manifest 每条 `rmsDb` | TTS 合成静音/失败；检查 `build/tts/` |
| `facts` | `facts.json` 的 `value` `beats` `source` | value 是「念法」不是「写法」；引用错 beat；漏 source |

**反向验证**：`pnpm exec tsx skills/tech-explainer-video/scripts/check_video.mjs --self-test` —
在系统临时目录合成一棵 3-beat 好树（真视频：ffmpeg testsrc2 + sine），先断言好数据 PASS，再逐个凿洞：
**19 个洞每个都必须恰好被期望的 id 抓到**。实测 18.7 s。
第一条断言永远是「好数据放行」—— 门禁崩溃或误伤比漏抓更糟。

## 8. 人眼抽帧：机检绿了也不能省这一步

机检管「一致」，人眼管「正确」。`measure()` 只量带 `data-check` 的元素（`#caption`、`#kicker`、`hero` 的 big/title/sub、部分模板的标题），
**`formula`/`table`/`steps`/`flow`/`loopLayers`/`versus`/`rank`/`stats` 的宽内容量不到** —— 必须看。

流程：

1. 把每条 beat 的 `build/beats/<id>/hold.png` 拼成几页拼图（79 条 → 7 页 3×4，每格 800×450）：

   ```bash
   magick montage $(ls build/beats/*/hold.png) -tile 3x4 -geometry 800x450+4+4 -background "#333" sheet_%d.jpg
   ```

2. 逐页看，重点四条：**溢出**（文字出框/压到相邻元素）、**压字**（两行重叠）、**参差**（同排卡片高低/左边缘不齐）、**空帧**（数据没填）。
3. 再看 `frames/chapter-XX.jpg` 11 张关键帧确认成片里实际切出来的画面。
4. 有问题一次收齐、改 `stage.html`、重渲；**不要一条一条改着渲**（见下一节：改舞台 = 全量重渲）。

**本轮实际发现并修掉的 7 处**（全部是模板级缺陷，改 1 次舞台全量重渲后消失）：

| # | 模板 | 现象 | 修法（`assets/template/stage.html`） |
|---|---|---|---|
| 1 | `bookPages` | 上标签压在页卡顶部 | `.bp-lab.top{top:-6px}` → `top:-50px` |
| 2 | `bookPages` | 标签水平定位在「部分页」区间偏 16–110 px | 公式改成 `(from+to)*(96+18)/2+48` |
| 3 | `bookPages` | 便签贴纸压到脚注文字 | `.bp-row.has-note{margin-bottom:112px}` + `.bp-sticky{top:calc(100% + 58px)}` |
| 4 | `steps` | 4 张流程卡高低不一 | `.st-row{align-items:stretch}` + `.st-arrow{align-self:center}` |
| 5 | `versus` | 两列条目居中左缘参差 | 条目包 `.vs-items`（块居中、块内左对齐） |
| 6 | `layers` | 长行名「GLM-5.2 · Index-Share」压到色块 | `.ly-name` 宽 300 → 430 px |
| 7 | `paper` | 长印章（「48 层 / 24 层」等）压正文/出处 | `T.paper` 按字数估算印章宽度，给 `.pp-quote`/`.pp-src` 加内联 `padding-right` |
| 8 | `versus` | 2 个汉字的水印（「名称 / 结构」）在 420px 下竖排折成两行，外缘被舞台裁掉、内缘压到中缝虚线 | `.vs-ghost` 加 `white-space:nowrap`；`T.versus` 检测 CJK 后按字数把字号压到 `min(420, 760 / 字数)`（单字 420、双字 380） |

## 9. 增量迭代与缓存

缓存键（`build/clips/<id>.json` 的 `hash`），任何一项变就重渲该 beat：

```text
sha256({ beat 内容, baseFrames, fps, width, height, stageHash })
```

| 改了什么 | 参与重建的范围 | 实测代价 |
|---|---|---|
| 一条 beat 的 `say` / `caption` / `data` / 模板 | 那 1 条 TTS + 那 1 条片段 + 旁白轨 + 混流 | 约 1 s + 3.7 s + 20 s（还看改的条数） |
| 只改 `facts.json` | 不重渲任何片段，机检重跑 | 约 10 s |
| 改 `stage.html` 或 `vendor/three.min.js` 任意 1 个字节 | `stageHash` 变（哈希覆盖两者）→ **全部重渲** | 约 5 分钟（全量） |
| 改 3D beat 的 `data`（marker / yaw / focus） | 只那 1 条（`stage.html` 不动） | 约 10 s（含 3D 逐帧截图） |
| 改 `meta` 的 `fps` / 尺寸 | 全部失效 | 全量 |
| 升级 three.js（换 `vendor/three.min.js`） | `stageHash` 变 → 全量重渲 | 开发依赖 `three` 在仓库 `package.json`；用 esbuild 重新打包 IIFE 的完整命令见 P16 |
| `--only b006,b048` | 只重渲列出的；**其余必须已有缓存片段与 sidecar，否则报错** | 调试用 |

因为「改舞台 = 全量重渲」，**视觉缺陷要一次性收齐再改**；修完先跑一遍干测（零溢出），再全量重建，事后逐张复核修复的帧。

`--force` 忽略片段缓存全量重渲，用于怀疑缓存被污染时（正常不需要，哈希已经覆盖内容）。

## 10. 踩坑实录

**P1 — 舞台改 1 行 CSS，5 分钟没了。** 缓存键包含整文件 `stage.html` 的哈希；改了 `.bp-lab` 就触发 79 条全部重渲。
这不是 bug，是取舍：逐模板哈希会让「共享 CSS 改一行→只有部分模板失效」变得难以推理。
对策：把发现的所有视觉问题攒齐、一次性改、一次性重渲。

**P2 — `--only` 曾经静默变成全量。** 早期实现里 `--only` 没列出的 beat 如果没缓存会落到「照样渲染」，于是调试一条 beat 却等了全量。
现在语义钉死：未列出的 beat 必须命中缓存，缺则抛错；想全量用 `--force`。

**P3 — `bookPages` 的标签公式只对「整本」区间对。** 原公式在 `from=0, to=count-1`（整本）时恰好居中，
一到「只标第 3–5 页」这种部分区间就偏 16–110 px。正确是页卡宽 96 + 间距 18：`(from+to)*(96+18)/2+48`（`+48` 是第一张页卡的左边界偏移）。**一定要用非整本区间测一次。**

**P4 — 便签与脚注抢空间。** `.bp-sticky` 原来按「行高固定」排版，没算脚注；长便签直接盖在 `.bp-foot` 上。
修法不是挪像素，而是给带便签的行预留 `margin-bottom:112px` + 绝对定位 `top:calc(100% + 58px)`，并删掉 JS 里写内联 top 的旧逻辑（两套定位互相打架，旧的那套是 no-op 死代码）。

**P5 — `align-items:center` 让卡片高低不齐。** `steps` 的每张卡文案行数不同；行容器居中时卡片按自身内容高度居中而不是等高。
改 `stretch` 等高，箭头单独 `align-self:center`。**凡是「一排卡」的模板都该问一句：等高了吗？**

**P6 — `width:300px` 的行名列装不下真实名字。** 设计时按短名（「Beam」）定的列宽，写稿时填进来「GLM-5.2 · Index-Share」就压到色块。
列宽要按**最长可能的值**定，不是按平均值；改 430 px 一次了事。

**P7 — `paper` 的印章是装饰，但它会盖字。** 印章是绝对定位的；引文与出处行的右边界没给它留白。
`T.paper` 按印章字符估宽（CJK 62 px / 空格 17 / 大写 42 / 小写数字 36 / 其它 30，加 104，上限 540）后对 `.pp-quote` / `.pp-src` 加内联 `padding-right`。
**凡是绝对定位的装饰件，都要给正文留 footer 空间。**

**P8 — 门禁的硬编码检查会命中对象键。** `packages/gate/test/skills.test.ts` 的 `checkNoHardcodedBins` 只剥引号内的文本，
`runChecks(outDir, { ffmpeg: encoder, ffprobe: prober })` 里裸写的 `ffmpeg:` / `ffprobe:` 会被判成硬编码外部可执行名。
对策：`runChecks` 的注入参数叫 `encoder` / `prober`；外部程序一律走 `platform.ffmpeg()` / `platform.ffprobe()`。写脚本前先记住这条正则：
`(?<![\w/.-])(google-chrome|chromium|msedge|ffmpeg|ffprobe|magick)(?![\w-])`。

**P9 — `vitest` 的 `unit` project 会收录 `skills/*/test/**/*.test.ts`，默认超时只有 30 s。**
本 skill 的 `selftest()` 实测 18.7 s（无争抢时）到 30 s+（构建在后台抢 CPU 时），所以测试里显式写 `240_000` 超时；
进程级 `spawnSync(process.execPath, ['--import','tsx', …check_video.mjs, '--self-test'])` 也照此办理。

**P10 — 文档里的数字要脚本算出来，不要手抄。** `assets/example/README.md` 初稿把旁白字数写成 1351 字（实为 4351）、
beat 区间与章节文件清单全写错（凭记忆写的）。对策：`storyboardStats()` 的输出直接贴；测试里把 `79 / 11 / 4351` 与章节区间锁死，
文档再漂移测试就红。

**P11 — `measure()` 的盲区是宽内容。** 机检 `layout` 只查 `#caption`、`#kicker`、部分模板标题的溢出记录；
`formula` / `table` / `steps` / `flow` / `loopLayers` / `versus` / `rank` / `stats` 的宽内容量不到。
别因为 14/14 通过就跳过抽帧；本轮 7 处缺陷里有 6 处在 `measure()` 盲区里。

**P12 — 字幕的 60 字上限是粗闸，不是目标。** 44 px 单行实际约 41 个全角字；normalize 的 60 字只拦明显失控。
写稿时就按 30–40 个全角字压 caption，别指望 normalize 报错帮你。

**P13 — `versus` 的 `ghost` 是按拉丁字母设计的，汉字会竖排折行。** `style-spec` 写「≤3 字符」，是因为
「US」「CN」「Node」「Bun」这类拉丁词在 420px 下怎么都单行；写「名称」「同盟」「现实」这类双汉字时，
每个字 420px，两个就 830px 超了 850px 栏的可用宽度（栏宽 − 左右 padding 88），于是折成竖排两行，
上面一个字被舞台裁半边、下面一个字压到中缝虚线。修法（两处，已在模板里）：
`.vs-ghost` 加 `white-space:nowrap` 永不换行；`T.versus` 检测 `ghost` 含 CJK 时按字数缩字号
`min(420, 760 / 字数)`（单字 420、双字 380、三字 253），拉丁保持 420 让它自然出血。
**凡是「字号写死 420px 的大字装饰」，都要拿最长/最宽的汉字串再测一次——拉丁长度 ≠ 汉字宽度。**

**P14 — 旁白里别塞外文字形（假名 / 谚文 / 天城文 / 藏文）。** 音色是 zh-CN，`say` 里写 `क`、`한`、`ㄱ` 这种字形
会被跳过或读成噪声，听感像「念到一半断了」。字形留给 `data` / `caption`（屏幕上看得到），`say` 用口语描述：
「辅音字母自带一个默认元音，加个附标，音就换了」。第四支初稿有 6 条 `say` 踩坑（b012 假名、b013 五十音字母名、
b021 `k-t-b`、b023 天城 अ/क/कि、b028 谚文 jamo、b029 한），改口语后增量重跑只花 TTS 7.5 s + 舞台 24.4 s。
自检：写完后在 `say` 上扫一遍非拉丁文字（或把 beat 的中文 `say` 逐条读出声），有一处就改。

**P15 — 字体栈只写拉丁 + CJK，其他脚本靠隐式回退会挑到旧字体。** 原先 `--sans` 只有 `Segoe UI / Microsoft YaHei UI / PingFang SC / Noto Sans SC`，
CDP 实测：汉语/假名 → YaHei UI、谚文 → Malgun Gothic、天城 → Nirmala UI、藏文 → Microsoft Himalaya、吉兹 → Ebrima 都没问题，
**泰文却落到旧字体 Tahoma**；而同机装了 Leelawadee UI。修法：把各脚本本机字体显式写进 `--sans`（顺序与实测命中见 style-spec §3.2）。
两条反面经验：**① 显式加字体前必须复测会不会抢字形**——`Segoe UI Historic` 会把阿拉伯短元音 U+064E 从 Segoe UI 抢走，
`Segoe UI Emoji` 会抢走 `↻` / `☑`，所以两者都不进默认栈；**② 假名在 `Yu Gothic UI` 之前已由 YaHei 命中**，中文片的假名仍是 YaHei 字形，别为了「日文字体」把 `Yu Gothic UI` 提到 CJK 字体前面（会改全部汉字字形）。
改 `--sans` 后要重渲该片（`stageHash` 变）并复看 hold 帧。

**P16 — 3D 模板（three.js）的四个坑：模块加载、画布保留、标签尺寸、视角与淡出。**

- **`file://` 下 ES module 被 CORS 拦**：一开始直接 `import * as THREE from '../vendor/three.module.js'`，舞台是 `file://` 打开的，module script 跨源被拒。修法：esbuild 打成一个 IIFE 经典脚本（`--format=iife --global-name=THREE --minify --legal-comments=none`）落 `assets/template/vendor/three.min.js`（r188，761 KB，MIT）；舞台里 `<script src="vendor/three.min.js">` 同步加载，`window.THREE` 直接用。
- **必须 `preserveDrawingBuffer: true`**：Playwright 截图可能落在下一帧，不保留绘制缓冲会截出黑画布；`setPixelRatio(1)` 把画布钉死在 1920×834。
- **标签尺寸别缓存**：`layoutLabels()` 第一版把每个标签的 `w/h` 量一次就存下（初值 180×44），两行标签（`label` + `sub`）还没量到真实高度就参与防重叠，b013 里「原始印欧语」和「日耳曼语族」直接压在一起。改成**每帧现量** `offsetWidth/offsetHeight`，按 y 排序、横向有交集且纵向相撞就把后一个向下推（+4px 间隙），最后 clamp y∈[34,788]。
- **「转到哪个经度」和「谁是大标签」要拆开**：`focus` 既让 marker 拿大标签/大点/脉冲环，又把地球转到它正面；b010 想同时露出五大语系，自动 yaw 把其余点转到背面，`facing<=0.02` 的标签 `display:none`，第一版只剩一两个标签。修法：给 globe 加 `yaw` 字段直接指定结束视角经度，`focus` 只控「谁是大标签」；淡出阈值改严（`facing<=0.02` 才隐、0.02→0.18 渐显），标签底加深到 `rgba(2,5,10,.78)`。
- **实测与降级**：在 headless `--disable-gpu --force-device-scale-factor=1` 的探针页上 WebGL2 可用，1920×834 场景 draw ≈2.9ms/帧、截图 ≈121ms/帧；WebGL 不可用时 `GL3.available()` 为假，`T.globe3d` / `T.tree3d` 改写 2D 列表 `gl3Fallback()`（不报错，也不立体）。`stageHash` 把 `vendor/three.min.js` 也哈希进去——换 vendor 或改 `stage.html` 都会全量重渲。
- **3D beat 的最终画面必须逐张人眼看标签**：`measure()` 只查标签出不出界，查不出重叠与淡出（那是投影后的中文），b010 / b013 的两轮返工都出在这里。

**P17 — 长片 `edge-tts` 并发 4 路会触发 `NoAudioReceived` 限流（2026-12-25 实测）。** 51 条 4 音色（`Yunyang` / `Yunxi` / `Xiaoxiao` / `Yunjian`，全部从 `personas/voice.md` 在册快照现取）在并发 4 路下跑到 12 条即报 `NoAudioReceived`，逐一单测 4 个音色又全通。修法：**并发降到 2 + 最多 5 次指数退避重试（`1500ms × attempt`）+ 每条新合成后 `350ms` 节流 + 进度每 10 条回显**。实测重试成功自动救回偶发失败（如 `b32`），51/51 全过且命中内容寻址缓存。

**P18 — `bgm-bed` 边车文件是 `<audio>.wav.json`，不是 `<audio>.json`（2026-12-25 实测）。** `feuille bgm gen --provider local --out bgm_raw.wav` 实际产出 `bgm_raw.wav` + **`bgm_raw.wav.json`**。自定义混流脚本若误读 `bgm_raw.json`，会在全部 51 条渲染完后的最后两秒 `ENOENT` 退出（幸好有缓存 0.1s 复用）。读取边车前先对齐 `feuille bgm gen` 的实际命名约定。

**P19 — PowerShell 5.1 + `pnpm exec tsx` 会吞掉或按逗号拆开 `--only=a,b,c`。** 实测用 `pnpm exec tsx build_cinematic.mjs --only=b06,b09,...` 时脚本打出 `0 rendered / 51 reused`（误以为全命中）。修法：**增量筛选同时支持环境变量（如 `$env:ONLY='b06,b09,...'`）和 CLI 旗标**，且启动后第一行打印 `[filter] ONLY=...` 回显——没看到回显就不算生效。

**P20 — 电影级 3D 舞台四坑与视觉质检闭环（2026-12-25，51 beats / 16.27 min 实测）。**
- **方形星空粒子**：`THREE.PointsMaterial` 不贴 `map` 时渲染硬边方块，离相机近时变成巨大米色方片。必须用程序化圆形径向渐变 `CanvasTexture` + `depthWrite: false` + `AdditiveBlending`，并把粒子推到背景深处。
- **HUD 读数单一事实源**：`surface3d` 马鞍面曾出现 `内角和 < 180°` 配 `马鞍面 · 约 192°` 的硬矛盾（文案按 `phase` 切阈值，度数按公式算，两套阈值错位）。**符号、文字状态、颜色必须全部从同一个实测数值派生**（纪律 7）。
- **边界、穿模与真上标**：3D 几何/坐标轴易越界压住顶部标题和底部字幕，需拉远相机或缩轴长；积分薄片放波面前沿避免穿模；3D 标题需走富文本渲染 `e<sup>iθ</sup>` 而非 ASCII `e^(iθ)`；`step`/`timeline` 长副标题人工查有无末尾孤字折行（如 `法）`）。
- **耗时与只读子代理质检**：1920×1080 软光栅 51 beats（含 11 个 3D 镜头，每条 84–105 动画帧）全量渲染约 **1685s（~28 min）**；因此必须先过预检、有增量缓存、修复走 `ONLY=` 局部重渲。**批量关键帧审核委托只读子代理返回纯文本报告**（避免主会话批量读图触发 TTFT 悬崖）。

**P21 — Google 服务可用优先、不可用即降级 + 防限流三规（2026-12-25 实测）。**
- **区分两类错误，别混着重试**：Google AI Pro 网页端权益（Nano Banana / Flow / NotebookLM）**不会**自动转成 AI Studio `GEMINI_API_KEY` 付费层额度——Free Tier key 调 `models.list` 返回 `HTTP 200`，但生图返回 **`HTTP 429 RESOURCE_EXHAUSTED (limit: 0)`**（重试无意义，须换付费层 key 或转网页端）。Antigravity 内置 `image-generator`（`gemini-nano-banana-3`）则属**间歇性余量**：并发 6 张/3 张会集体撞 `HTTP 503 No capacity`，单发可成功落盘（如 `plate-01.jpg`）。
- **防限流三规**：① 生图**单张串行**，不并发打满；② 连续 503 按纪律 17 止损切换降级，不盲目死磕重试；③ **注意内置 `image-generator` 输出 `.jpg` 而非 `.png`**，素材解析器按 `.mp4（Flow）> .png > .jpg（Nano Banana）> Three.js 3D 兜底` 优先级探测。
- **可选插槽不卡主干**：把英文 Prompt 集中写进 `FLOW_PROMPTS.md`，随时可后补素材并走 `ONLY=` 增量重渲。

## 11. 做一期新片的最小清单

- [ ] 拆源片：时长 / 节奏 / 章节 / 体量 / 画面规格 / 配色语义 / 音频有无 BGM 各有数字
- [ ] 叙事三层过一遍（narrative-craft §4）：钩子在前 3 条、章节标题写成判断句、每章至少一个具体实例、最后 2–3 条回扣开场；新增数字都进 `facts.json`
- [ ] 章节表（≤12，标签 ≤6 汉字，开场 `null` 在最前，每章 ≥1 条）
- [ ] `00-meta.json`：`slug` / `title` / `fps` / 尺寸 / `tts{voice,rate,pitch}`
- [ ] 按章写 `NN-*.json`：先 `say`，再 `caption`（≤40 全角字），再 `kicker`，最后挑模板填 `data`
- [ ] 3D 落点留 1–2 个（`globe3d` 讲分布/路线、`tree3d` 讲谱系），其余 beat 走 2D
- [ ] 色表写死：一个概念一个颜色，全篇不变
- [ ] `facts.json`：每个关键数字一行，`value` 用上屏写法并逐字出现在引用 beat 里，`source` 非空
- [ ] `normalizeStoryboard` 零错误（build 一开头就会报，零错误才进渲染）
- [ ] 出片 → 读日志 → 机检 14/14 → `--self-test` 好数据放行 + 19 凿洞全抓
- [ ] 人眼抽帧：全部 `hold.png` 拼图 + 每章关键帧，检查溢出 / 压字 / 参差 / 空帧；**3D beat 额外看标签是否重叠、是否淡出**
- [ ] 要改舞台：一次收齐再改 → 干测零溢出 → 全量重渲 → 逐张复核修复帧
- [ ] `pnpm check:skills` 与测试全绿（含本 skill 的 `test/tech-explainer.test.ts`）

## 12. 跨题材通用性验证（五支新片）

原演示项目（79 beats）是「AI 技术盘点」。为验证模板与流程对其他题材同样成立，另做了五支题材各不相同的片子，
输入统一归档在 skill 内 `assets/cross-topic/<slug>/`（单文件 `storyboard.json` + 同目录 `facts.json`；`examples/` 被 `.gitignore` 整体忽略，不能存源），输出 `--out examples/<slug>`：

| slug | 题材 | beats / 章 / 字数 | 成片（时长 / 帧 / 体积） | 机检 |
|---|---|---|---|---|
| `ts-bun-explainer` | 语言原理：TypeScript 类型擦除 × Bun 运行链路 | 33 / 8 / 1505 | 239.6 s / 7187 帧 / 15.41 MB | 14/14 |
| `ide-cli-ade` | 工具史：IDE → CLI → ADE 的三次换挡 | 33 / 8 / 1599 | 272.1 s / 8163 帧 / 16.16 MB | 14/14 |
| `ww1-1914-1918` | 历史叙事：一战的起因、经过、结果 | 36 / 9 / 2190 | 388.5 s / 11655 帧 / 24.08 MB | 14/14 |
| `writing-systems-12` | 语言科普（叙事重写）：12 种书写体系，主线「一把尺子量到底」；`globe3d` + `tree3d` | 36 / 10 / 2710 | 503.2 s / 15095 帧 / 31.71 MB | 14/14 |
| `language-classification` | 语言科普（新片）：人类语言的分类，四把尺子 语系 · 形态 · 语序 · 接触；`globe3d` + `tree3d` | 35 / 10 / 2866 | 552.0 s / 16560 帧 / 32.87 MB | 14/14 |

五支的实测结论：

- **单文件 storyboard 撑得住 36 beats / 10 章**：不必拆 `NN-*.json` 目录；把 `--storyboard` 指到 `assets/cross-topic/<slug>/storyboard.json` 即可，
  `facts.json` 同目录自动找到，产物落在 `--out examples/<slug>`，输入与产物不冲突。
- **`timeline` 双侧写法可用**：`side:"top"` / `"bottom"` 交替 + 同一 tick 两侧各放一条（如 `ww1` w028 的「11 月」），
  画面不打架；tick 文字超过 4 个字符（`1912–13`、`1917-04`）也可读。
  **7 个 tick 是上限**：间距 1620/7 ≈ 231px，pill 名要压到 ≤4 个汉字（4 字 pill 约 202px），5 字就会和邻格贴上。
- **`stats` 的长数字有自动降档兜底**：`1917-04-06`、`1919-06-28` 这种 10 字符值降到 88px 后落在卡内，不溢出。
- **`table` 4 列 × 5 行、`steps` 4 张、`flow` 5 节点、`layers` 4 行 × 6 块**都经实测，无溢出；
  第四支还压到过 **`table` 6 列 × 7 行**（五十音图 a 到 m 行）与 3 列 × 7 行（谱系表），也没溢出。
- **非拉丁文字原样上屏可行**：12 种文字（汉 / 假名 / 谚文 / 拉丁 / 希腊 / 西里尔 / 阿拉伯 / 希伯来 / 天城 / 泰 / 藏 / 吉兹）
  在 `table`、`hero`、`bullets`、`timeline`、`versus` 里实测正常，无 tofu；阿拉伯 harakat、希伯来 niqqud 组合字符在表格单元格里不散架。
  字体由 `--sans` 显式列出的本机脚本字体命中（Segoe UI / YaHei UI / Malgun Gothic / Nirmala UI / Leelawadee UI / Microsoft Himalaya / Ebrima，实测命中表见 style-spec §3.2）；RTL 只放独立单元格 / 整行，不和中文同一行；`versus` 水印用拉丁 `AR` / `HE`。
- **`facts.json` 同样适用非技术题材**：年份、日期、伤亡数字、条约条款号、字母数（26 / 28 / 33 / 44 / 46 / 231 …）都能逐条锚到引用 beat；
  二手转述类来源（官方文档、发布博客、常见估算）的 `source` 要写明「要点转述 / 常见估算」，不伪造引文（`paper` 的 `tag` 也写「要点转述」）。
  有争议的计数别进台账：天城文字母数（46 / 47 两种口径）就没写进 `facts.json`，只写无争议的 33 辅音。
- **查出的模板缺陷只有一个**：`versus` 的 `ghost` 写 2 个汉字会竖排折行并被裁边（前三支里共 4 处：`名称/结构`、`同盟/协约`、`计划/现实`、`想象/现实`）。
  已按 §8 第 8 行 + P13 修复，并加进 `test/tech-explainer.test.ts` 做防回归。第四支 0 处新模板缺陷。
- **第四支独有的坑是「旁白 vs 字形」**：`say` 里塞假名 / 谚文 / 天城文字形，zh-CN 音色读不了 → 已按 P14 改成口语，字形只留 `data` / `caption`。
- **前三支的 `hold.png` 全部逐张人眼复核**（33 + 33 + 36 = 102 张）+ 每支逐章关键帧；后两支（writing-systems-12 重写版 36 张 + language-classification 35 张）同样逐张复核，合计 173 张。

**后两支（叙事 + 3D 验证片）**

- **叙事重写不改事实**：`writing-systems-12` 从 35 beats / 2028 字扩到 36 / 2710 字，章节名换成读者记得住的判断句（「切一拍」「只写辅音」「元音附标」「谚文设计」），新增的时间轴数字（3200 / 1800 / 1050 / 800 / 前 250 / 7 世纪）全部补进 `facts.json`（补 6 条，合计 23 条全对账）；`language-classification` 35 beats / 2866 字 / 21 条 facts，两个反对答案开场、四把尺子贯穿、土耳其语 ev → evlerimizde 做戏、收尾 `4` 回扣。
- **3D 模板实测**：`globe3d` 用于「五大语系分布」（b010，5 个 marker + 南岛语系 台湾→马达加斯加 弧线）与「字母传播」（b017，4 个 marker + 2 条弧线）；`tree3d` 用于「印欧语系树」（b013，根 + 4 枝 + 12 叶）与「字母谱系树」（b032b，根 + 3 枝 + 6 叶）。四张 3D hold 逐张人眼过：无标签重叠、无淡出、无溢出。
- **3D 的代价**：构建立刻就是 `--disable-gpu --force-device-scale-factor=1`（`build_video.mjs` 的 chromium 启动参数），3D 走 CPU 光栅；探针页实测 1920×834 场景 draw ≈2.9ms/帧、截图 ≈121ms/帧（2D beat 没有单独计时）。两支片全量 stage 实测：`writing-systems-12` 204.2s / 36 条（均 5.7s）、`language-classification` 193.2s / 35 条（均 5.5s）；3D beat 的 `span` 2.6 / 2.8s 比 2D 的 1.19s 均值长，帧数相应多（如 language b010 的 anim 帧 78、总帧 393）。
- **查到两处 3D 缺陷（均已在 stage.html 修掉）**：标签尺寸缓存导致两行标签互相压住（`layoutLabels` 改每帧现量）；`focus` 主导地球视角导致其余 marker 转到背面淡出（新增 `yaw` 字段把「视角经度」与「谁是大标签」拆开）。详见 P16。
