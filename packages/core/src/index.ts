// @feuille/core —— feuille 核心包入口
//
// 模块按 P2–P5 分批迁入（platform / errors / ledger / framehash / tts / audio /
// timeline / textlayer / compose / render / covers / manifest / metrics / data /
// audit / rig / scenes / devices / persona）。**P0–P8 迁移已收官，Python 实现
// 已退役删除**——权威门禁是 `pnpm verify`（typecheck + 全部 vitest），不存在
// 「另一套 Python 门禁」了。各模块配金样本 parity + 反向验证（纪律 2）。

export const VERSION = '0.1.0'

// spike 1（edge-tts v2 客户端）——P3 tts 模块的种子
export * from './tts/index.js'

// spike 2（sharp + canvas 成像管线）——P3 textlayer / P4 rig·scenes 的种子
export * from './imaging/index.js'

// ---- P2 基础层（命名空间导出：ledger 自带 schema VERSION，与包 VERSION 同名不同义，
// 混在顶层会静默遮蔽）----
export * as platform from './platform.js'
export { FeuilleError } from './errors.js'
export * as errors from './errors.js'
export { FPS_DEFAULT, snapToGrid, framesFor, frameToSec } from './grid.js'
export { rfftMag, fftPow2, dftAny, readWav, wavHeader, writeWav, type WavInfo } from './dsp.js'
export * as dsp from './dsp.js'
export * as argv from './argv.js'
export * as packaging from './packaging.js'
export * as ledger from './ledger.js'
export * as framehash from './framehash.js'

// ---- P3 音画内核（flat 导出：tts/imaging 已在顶层）----
export { roundHalfEven } from './num.js'
export * as audio from './audio.js'
export * as timeline from './timeline.js'
export * as textlayer from './textlayer.js'
export * as compose from './compose.js'
export * as render from './render.js'
export * as covers from './covers.js'

// ---- P4 数据与人物场景（命名空间导出）----
export * as data from './data.js'
export * as audit from './audit.js'
export * as manifest from './manifest.js'
export * as metrics from './metrics.js'
export * as rig from './rig.js'
export * as scenes from './scenes.js'
export * as devices from './devices.js'
export * as persona from './persona.js'
export * as section_patch from './section_patch.js'
export * as scene_schema from './scene_schema.js'
export * as parse_scene from './parse_scene.js'
export * as scene_draft from './scene_draft.js'
export * as scene_audio from './scene_audio.js'
export * as lesson from './lesson.js'
export * as themes from './themes.js'

export * as feed from './feed.js'
export * as html from './html.js'
export * as llm from './llm.js'
export * as grounding from './grounding.js'
export * as cluster from './cluster.js'
export * as preview from './preview.js'
export * as facts from './facts.js'

export * as skillCatalog from './skill_catalog.js'
export { parseAtlas } from './grammar/schema.js'
export { renderAtlas } from './grammar/render.js'
export { run as runGrammar } from './grammar/command.js'
