---
name: character-rig
description: >
  人物绘制、角色表情、人设校验、背景场景与装置外框。Character rig, persona validation and scene primitives.
  Not for 写课件（lesson-scene）或导出视频。
---

# Character Rig & Scene Primitives

## 快速开始

- 示例：检查角色脸型和表情是否能被渲染器识别。
- 输入：人设字段，绘制时另需注册场景或装置名及尺寸。
- 交付：有效注册键、校验结果或绘制基元。
- 验收：用 pnpm exec feuille persona validate 检查班底，绘制时另核对目标场景。

Everything the renderer draws a person or a background with. The implementation
lives in **library**（`core.rig` / `core.scenes` / `core.persona`，@feuille/core）；本 skill 是
它们的**说明书**——怎么选、怎么排障、怎么加新东西。It is a **primitive layer**,
not a pipeline: callers compose these, they do not run them end to end.

## 前置输入契约

| # | 必须明确 | 缺了会怎样 |
|---|---|---|
| 1 | 人设字段（脸型 / 表情 / 发型 / 配色） | `validatePersona` 直接判非法 |
| 2 | 场景名或设备样式名 | 必须取注册表里真实存在的键，**不许自造** |
| 3 | 输出尺寸与超采样倍率 | `DrawScaled` 的倍率错了整批重画 |

## 边界

**本 skill 是「绘制基元」的知识事实源**（选型方法、排障判据、注册纪律）；
实现与注册表本体在 library 的三个模块里：

- `rig` — 人物 rig 本体。色表（`THEME`/`SCENE`/`NECK_SHADE_F`）、随机与物理
  （`rnd`/`gaze`/`phys`/`jumpHeight`）、插值与缓动（`mix`/`hexc`/`easeOutCubic`/
  `popScale`）、以及 `MOOD_FACE`/`EYE_MOOD`/`FACE_SPECS`/`JAW` 等规格注册表。
- `scenes` — 背景场景原语。`SCENES` 注册表，
  `DrawScaled` 超采样代理与 `prerenderBg` 渐变背景装配。
- `persona` — 人设契约校验器。`validatePersona` / `validateRoster` 是纯函数、
  不做 I/O，因此反向验证可以直接喂坏数据；不读本文档也能独立跑：
  `pnpm exec feuille persona validate`。

**不做 / 转交**：

- 写/解析/校验课件 → `lesson-scene`
- 成片 → `karaoke-video`（单卡片海报驱动）/ `storyteller-video`（多幕评书，说书人从 `core.data.storytellers()` 现取）/ `multilingual-video-poetry`（实拍驱动）
- 多语种字体子集与逐字着色 → `one-page-poster`
- 写发布词 → `publish-copy` / 发到平台 → `multilingual-video-publishing`

## 两条纪律

**合法值一律现取注册表，不复制**（纪律 7）。`persona.ts` 的脸型判定直接读
`rig.FACE_SPECS` 的键——那正是绘制规格的唯一事实源；抄一份名单，
绘制改了而校验没改，就会出现「渲染得出来但校验拒绝」的静默分歧。

**skill 之间不横向伸手**。lesson-scene 的校验层（scene_schema / scene_draft /
doctor）与本 skill 站在**同一份** library 注册表上，谁也不许把名单抄走一份。

## 代码归属

拥有模块：（无）

实现与注册表全在 **library**（`rig` / `scenes` / `persona`）——事实源见
`ownership.json`，由 @feuille/gate 的 vitest 门禁（`pnpm verify`）与本段双向机检。本 skill 只留说明书，

`devices`（装置外框样式注册表）同样归 library——本 skill 的装置画法与
lesson-scene 的校验判据取的是同一份。
