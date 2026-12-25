// make_publish.mjs — 「水果名称」系列：发布侧产物生成（facts.json + copy-*.md + manifest.json）
//
// 与 foodnames 版的差异：
// - 没有逐词「借自 X」tag → 词源来路统计不存在；结构量 = 集 / 4 果 / 12 语。
// - 数据直接读 examples/fruitnames/data/fruitlist.json（单事实源），不另发一期 JSON。
// - 旁白实测复用 series/foodnames/measure_narration.mjs（video.json + tts 同布局）。
//
// 跑法（usine/ 下）：
//   node --import tsx series/fruit-vocab-series/make_publish.mjs --episode 1 --out examples/fruitnames-ep01
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { measureNarration, probeVideoMeta as probe } from '../_shared/media.mjs'
import { buildSeriesManifest } from '../_shared/publish.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const USINE = resolve(here, '..', '..')

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}
const EPISODE = Number(arg('episode'))
const OUT = resolve(arg('out'))
const PUBLISH = join(OUT, 'publish')
if (!EPISODE) { console.error('usage: make_publish.mjs --episode <N> --out <dir>'); process.exit(1) }
if (!existsSync(PUBLISH)) { console.error(`✖ 发布词目录不存在：${PUBLISH}——先写 publish/*.md`); process.exit(1) }

process.chdir(OUT) // manifest 的素材相对路径按期目录解析

const list = JSON.parse(readFileSync(join(USINE, 'examples', 'fruitnames', 'data', 'fruitlist.json'), 'utf8'))
const ep = list.episodes.find((e) => e.episode === EPISODE)
if (!ep) { console.error(`✖ fruitlist.json 里没有第 ${EPISODE} 集`); process.exit(1) }
const SLUG = ep.slug

const landscape = join(OUT, 'out', `${SLUG}_landscape.mp4`)
const portrait = join(OUT, 'out', `${SLUG}_portrait.mp4`)
for (const v of [landscape, portrait]) {
  if (!existsSync(v)) { console.error(`✖ 成片不存在：${v}——先跑完产线再出清单`); process.exit(1) }
}
const lProbe = probe(landscape)
const pProbe = probe(portrait)

const nar = measureNarration(OUT)

const videoCfg = JSON.parse(readFileSync(join(OUT, 'video.json'), 'utf8'))
const bedFile = videoCfg.bgm && videoCfg.bgm.file
if (!bedFile) { console.error('✖ video.json 里没有 bgm——这一期没床，发布前必须补'); process.exit(1) }
const bedSide = JSON.parse(readFileSync(join(OUT, `${bedFile}.json`), 'utf8'))

// ---------------------------------------------------------------- 事实表
// 规则同 foodnames：读者面出现的每个数字都要能在本表找到出处；表里的数
// 全部由数据/实测推导，不抄文案。
const facts = {
  episode: EPISODE,
  fruits_compared: 4,
  locales: 12,
  tts_voices: 12,
  videos: 2,
  duration_sec: lProbe.duration_s,
  duration_portrait_sec: pProbe.duration_s,
  frames: lProbe.frames,
  fps: lProbe.fps,
  width_landscape: lProbe.width,
  height_landscape: lProbe.height,
  width_portrait: pProbe.width,
  height_portrait: pProbe.height,
  sync_checks: 12 * 3,
  narration_rms_dbfs: nar.narration_rms_dbfs,
  bed_rms_dbfs: bedSide.measured.rms_dbfs,
  bed_duration_sec: bedSide.measured.duration_s,
  bgm_gain: videoCfg.bgm.gain,
}
writeFileSync(join(PUBLISH, 'facts.json'), JSON.stringify(facts, null, 1) + '\n', 'utf8')

// ---------------------------------------------------------------- 清单（直读 publish-copy H2 发布词）
const [man, problems] = buildSeriesManifest({
  publishDir: PUBLISH,
  lang: '水果系列',
  locale: `ep${String(EPISODE).padStart(2, '0')}`,
  slug: SLUG,
})

console.log(`entries: ` + Object.entries(man).map(([k, v]) => `${k}=${v.length}`).join(' '))
console.log(`facts: 时长 ${facts.duration_sec}s / ${facts.frames} 帧 / ${facts.fps}fps · 旁白 ${facts.narration_rms_dbfs} dBFS · 床 ${facts.bed_rms_dbfs} dBFS · gain ${facts.bgm_gain}`)
if (problems.length > 0) {
  for (const p of problems) console.error(`PROBLEM ${p}`)
  process.exit(1)
}
console.log(`wrote ${join(PUBLISH, 'manifest.json')}`)
