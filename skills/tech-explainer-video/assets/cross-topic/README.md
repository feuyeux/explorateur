# 跨题材验证输入（五支新片）

这里的五个目录是 `tech-explainer-video` 的跨题材验证输入，统一为「单文件 storyboard + 同目录 facts」形态：

| slug | 题材 | beats / 章 / 字数 |
|---|---|---|
| `ts-bun-explainer` | 语言原理：TypeScript 类型擦除 × Bun 运行链路 | 33 / 8 / 1505 |
| `ide-cli-ade` | 工具史：IDE → CLI → ADE | 33 / 8 / 1599 |
| `ww1-1914-1918` | 历史叙事：第一次世界大战的起因、经过、结果 | 36 / 9 / 2190 |
| `writing-systems-12` | 语言科普：12 种书写体系（语系脉络 → 三把尺子 → 汉字 / 假名 / 谚文 / 方向谱系 → 三句话），用 `globe3d` / `tree3d` 做传播地图与字母谱系树 | 36 / 10 / 2710 |
| `language-classification` | 语言科普：人类语言的分类（四把尺子：语系 · 形态 · 语序 · 接触），用 `globe3d` 做五大语系地图、`tree3d` 做印欧语系树 | 35 / 10 / 2866 |

源文件放在 skill 内，而不是 `examples/<slug>/input/`：仓库 `.gitignore` 把 `examples/` 整体当可再生产物忽略（源文件归档在 `skills/*/assets/`），放在那里测试夹具会随克隆丢失。

## 重生成成片

```bash
pnpm exec tsx skills/tech-explainer-video/scripts/build_video.mjs \
  --storyboard skills/tech-explainer-video/assets/cross-topic/ww1-1914-1918/storyboard.json \
  --out examples/ww1-1914-1918
```

`facts.json` 与 `storyboard.json` 同目录，自动找到。成片、片段、`manifest.json` 都落在 `--out`。

写非拉丁题材时注意：外文字形放 `data` / `caption`，别放进 `say`——zh-CN 音色读不了（见 production-playbook 的 P14）。

叙事规范（脉络性 / 趣味性 / 实例性，以及 3D 模板用在哪些节骨眼）见 `references/narrative-craft.md`。
