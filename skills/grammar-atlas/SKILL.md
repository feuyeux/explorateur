---
name: grammar-atlas
description: >
  时态、体貌与语法对照，逐词或逐语素对齐中文意译，生成离线交互 HTML 图谱。Grammar atlas, grammatical tense, aspect and interlinear gloss.
  Not for 静态海报（one-page-poster）、多语种系列视频（multilingual-series）或场景剧本（lesson-scene）。
---

# 交互语法图谱

## 快速开始

- 示例：用英日例句解释正在进行，点击中文能找到对应语素。
- 输入：主题、例句、语法角色、逐词释义与中文对齐编号。
- 交付：可复用 JSON 和离线双向高亮 HTML。
- 验收：先校验语种、标注和双向编号，再核对实际语义、读音及交互。

## 前置输入契约

面向中文读者。先确定要比较的语法现象和说话情境，再选例句。区分事件时间、观察视角和语气，分别指出词形、助动词、时间词或语境提供的证据。允许语言之间没有一一对应的形式。

1. 按 [示例](assets/example/progressive.json) 写一份 JSON。顶层是 `title` 和 `items`，可加 `intro`。多场景时换成 `title` 和 `theaterScenarios`，每个场景含自己的 `title`、`items` 和可选的 `intro`。
2. 每项填 `langCode`、`langLabel` 与 `example`。地区码取自 languages 注册表，短码只在能唯一确定地区时使用。标签点明形式和作用。可以在同一语言内比较多个例句。
3. `example.native` 按原文逻辑顺序拆词或语素，`example.zh` 按自然中文语序排列。两侧各项填 `text` 和 `role`。非标点另填正整数 `pair`，原文还需逐词 `gloss`。同一编号可重复、跨词或不连续，作用范围只限当前例句。语义无直接对应的虚词标 `role: mod`、`pair: null`，标点用 `punct`，不编号。
4. 角色使用 subj（主语）、obj（宾语）、time（时间）、verb（动词）、tense（时体）、mod（修饰或虚词）、punct（标点）。`join: true` 表示本语素紧接前项。读音可用 `pron`，振假名用 `ruby` 或 `rubyParts`（逐段 t 和可选 r）。分段原文拼接必须等于 text。

## 从示例开始

在仓库根执行。首条命令只读，第二条在 examples 下生成单文件页面。已有文件默认拒绝覆盖，确认重建才加 `--force`。

```bash
pnpm exec feuille grammar check skills/grammar-atlas/assets/example/progressive.json
pnpm exec feuille grammar render skills/grammar-atlas/assets/example/progressive.json examples/grammar-atlas/progressive.html
```

浏览器离线打开 HTML。点「正在」检查英语 is 和 ing 是否同时点亮，另一例句不应变化。用 Tab、Enter 和 Esc 复查键盘操作。切换语法配色，核对日语振假名与语素连接。自动检查只证明结构和对应编号完整，译文、用法和发音需另行校对。

## 边界

- 一页纸静态排版交给 `one-page-poster`，单词环形图交给 `vocab-infographic`。
- 逐句/分集多语种跟读系列交给 `multilingual-series`，场景课件交给 `lesson-scene`。
- 兼容 grammatical-tense 中的对比剧场数据。只读 JSON，不执行外部脚本，不联网获取例句，不合成音视频。

## 代码归属

拥有模块：core.grammar

语种、书写方向和字体使用 core.data 的注册表。
