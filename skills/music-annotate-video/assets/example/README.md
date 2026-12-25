# assets/example — 德沃夏克《自新世界》产线（算法与踩坑对照笔记）

来源：`examples/dvorak-new-world/tools/`（2026-11-01 实船）。原 7 份 Python/librosa 时代的历史快照脚本（`opening_timeline.py` / `theme_timeline.py` / `b1_render.py` / `b2_build.py` / `b4_build.py` / `covers.py` / `credit_card.py`）已在 `@feuille/music` 完整 TS 归流后退役删除；本文件保留算法思路与旧→新纪律对照表，供排查历史问题参考。

## 现行纪律对照（旧 Python 做法 vs 现行 TS 包）

| 历史写法 | 现行纪律（以 `../../SKILL.md` 与 `AGENTS.md` 为准） |
|---|---|
| `import librosa` / `mido` / uv/python 3.11 | 全量 TS 化；分析原语用 `@feuille/core` 的 `core.dsp`（`rfftMag` / `readWav`）与 `@feuille/bgm` 的 `bandShare`；端到端产线在 `@feuille/music`（`packages/music/src/`）；不得引入 librosa（pyin/numba 会拖死机器） |
| 写死 `C:\Program Files\Google\Chrome\...` | 经 `@feuille/core` 的 `platform.browserPath()` 解析；skill 脚本禁止硬编码可执行名（gate 机检） |
| `--user-data-dir=<临时目录>` | **不要带**：macOS + Edge 实测图能出但进程永不退出（`AGENTS.md`、`packages/karaoke/src/build_video.ts`） |
| 把播放头烘进静态 SVG | 渲染只走 JS overlay（`assets/template/status-frame.html`）；两套播放头实现必然漂移（traps §17） |
| 时间码 `x1 - 180` | 用 `text-anchor="end"` 锚在绘图区右缘，按字宽推导（traps §16） |
| 每段局部 `vmax` 归一波形 | 用整段摘录的统一 `vmaxRef`，或显式标出刻度（traps §15） |

## 历史模块 → 现行 TS 包映射

- 有 MIDI 真值的和弦对齐 / 无真值的泛音和声 f0 聚段 → `packages/music/src/align.ts`（`feuille music align`）
- 录音 RMS / 频段探针 → `packages/music/src/probe.ts`（`feuille music probe`）
- 状态帧注入、分段精确帧数编码、逐场景 0 帧对账与两段式制作信息页 → `packages/music/src/build.ts`（`feuille music build`）
- 暖纸含墨扫描 → `packages/music/src/scan_ink.ts`（`feuille music scan-ink`）
- 旁白分段 TTS → `packages/music/src/narrate.ts`（`feuille music narrate`）
- 录音/乐谱来源台账 → `packages/music/src/source.ts` / `score.ts`（`feuille music source` / `score`）
