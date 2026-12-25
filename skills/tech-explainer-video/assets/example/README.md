# 示例项目：2026 开源模型注意力机制盘点

这是 `tech-explainer-video` 的正式演示输入：**79 个 beat / 11 章 / 4351 字旁白** 的浓缩版技术解说片
（`examples/tech-explainer-video-2026/video.mp4` 约 11 分 21 秒 / 41.7 MB）。

## 目录

```text
assets/example/
├── README.md                 本文件
├── facts.json                数字台账（关键数字 → beat → 出处）
└── storyboard/
    ├── 00-meta.json          { meta, chapters }
    ├── 01-intro.json         b001–b006  开场（chapter=null）：钩子数字 + 四个问题
    ├── 02-cost.json          b007–b013  第 1 章 两大开销
    ├── 03-how.json           b014–b020  第 2 章 怎样省
    ├── 04-swa.json           b021–b029  第 3 章 Sliding Window
    ├── 05-linear.json        b030–b046  第 4 章 Linear
    ├── 06-sparse.json        b047–b053  第 5 章 Sparse / Com…
    ├── 07-minimax.json       b054–b058  第 6 章 MiniMax
    ├── 08-compare.json       b059–b060  第 7 章 横向对比
    ├── 09-china-us.json      b061–b065  第 8 章 中美分化
    ├── 10-moe.json           b066–b071  第 9 章 MoE
    ├── 11-depth.json         b072–b075  第 10 章 深度
    └── 12-conclusion.json    b076–b079  第 11 章 结论
```

> 注：一个 beat 文件就是 beat 数组本身（不是 `{ beats: [...] }`），只有 `00-meta.json`
> 是 `{ meta, chapters }`。beat 数随改稿微调，以 `storyboardStats` 输出的 `beats` /
> `chapters` 为准；`build_video.mjs` 开头会打印 `N beats / M chapters / K 字`。

## 章节表

| 章 | 标签 | 区间（成片） | 讲什么 |
|---|---|---|---|
| — | （开场，章节条无激活段） | 0:00–0:43 | 三个钩子数字、四个问题 |
| 1 | 两大开销 | 0:43–1:36 | Prefill O(L²) 与 KV cache 带宽 O(L) |
| 2 | 怎样省 | 1:36–2:16 | 翻书比喻：Full / SWA / Linear / Compressed / Sparse + 2×2 分类 |
| 3 | Sliding Window | 2:16–3:35 | 只看最近 w 页；NoPE；ablation 78.25 → 6.51 → 53.95 |
| 4 | Linear | 3:35–6:03 | 固定状态矩阵；写/改/忘/按通道忘；KDA 与 GDN 比例 |
| 5 | Sparse / Com… | 6:03–7:10 | DSA、GLM Index-Share、DeepSeek V4 CSA/HCA/CSA-2 |
| 6 | MiniMax | 7:10–7:56 | M3 的 MSA；M1→M2→M3 的反复与结论 |
| 7 | 横向对比 | 7:56–8:18 | 谁省 KV、谁省计算、谁两者都要 |
| 8 | 中美分化 | 8:18–9:08 | 国内激进改架构 vs 美国 SWA + 少量 global |
| 9 | MoE | 9:08–10:14 | 高度收敛；Latent MoE、查表式记忆、稀疏保险、残差重设计 |
| 10 | 深度 | 10:14–10:51 | looped transformer（Inkling 2 Mini、GLM-5.4） |
| 11 | 结论 | 10:51–11:21 | 没有一家全 Full；看新模型只问两个问题 |

以上区间取自 `examples/tech-explainer-video-2026/manifest.json` 的 `chapters[]`（由 beat 帧数推导，不是手填）。

## 数据约定

- **一条 beat = 一句旁白 + 一条更短的字幕**：`say` 是口语（含「两万零四百二十九」这类读法），
  `caption` 是上屏版（`20429 帧`）——数字必须两边都能对上（`facts.json` 会核）。
- **语义色全篇统一**：`orange` 主强调 / `blue` Full / `green` SWA / `purple` Linear /
  `yellow` Compressed / `sparse` Sparse / `red` 代价与否定。
- **第 5 章标签显示成 `Sparse / Com…`**：11 段等宽章节条每段约 160 px，
  标签超过 6 个汉字会挤出，所以第 5 章标签在写稿时主动截断为 `Sparse / Com…`。
- **facts.json** 里的每个 `value` 必须逐字出现在它引用的某个 beat 的 `say` / `caption` /
  `kicker` / `data` 里（机检 `facts` 判据），`source` 写源片时间戳或出处。
- 正式的 `facts.json` 与讲述来源见 `examples/tech-explainer-video-2026/01-source-analysis.md`。

## 运行

```bash
# 仓库根（explorateur）
pnpm exec tsx skills/tech-explainer-video/scripts/build_video.mjs \
  --storyboard skills/tech-explainer-video/assets/example/storyboard \
  --out examples/tech-explainer-video-2026
```

最小 3-beat 示例（实跑：16.8 s 成片 / 504 帧 / 14-14 PASS，全流程约 20 s）见 `../template/storyboard.json` + `../template/facts.json`。
