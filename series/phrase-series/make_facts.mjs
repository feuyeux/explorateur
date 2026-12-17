// make_facts.mjs — 把「发布词里可以出现的数字」全部从产物读出来（唯一事实源）
//
// 为什么要有它：publish-copy 的头号失败模式是**编造规格**。`feuille copy check --facts`
// 会逐个核对文案里的数字有没有出处，所以事实表必须由产物生成，而不是手写。
//
// 读的东西：成片（ffprobe 时长/分辨率）、海报（PNG 尺寸）、expr.json（条目数/语种数）、
//           BGM 边车（旁白 RMS / 床 RMS / gain）。
//
// 跑法：node series/phrase-series/make_facts.mjs --project examples/frexpr --episode 1
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}
const PROJECT = resolve(arg('project', 'examples/frexpr'))
const EPISODE = Number(arg('episode', '1'))
const EP = 'ep' + String(EPISODE).padStart(2, '0')
const OUT = join(PROJECT, EP)

const probe = (p, entries) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', entries, '-of', 'csv=p=0', p], { encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : ''
}
const size = (p) => {
  const s = probe(p, 'stream=width,height')
  const [w, h] = s.split(',').map(Number)
  return [w, h]
}
const dur = (p) => Number(probe(p, 'format=duration'))

const data = JSON.parse(readFileSync(join(PROJECT, 'data', 'expr.json'), 'utf8'))
const ep = data.episodes.find((e) => e.episode === EPISODE)
const langs = data.languages.length
const items = ep.items.length

const landscape = join(OUT, `frexpr-${EP}-landscape.mp4`)
const portrait = join(OUT, `frexpr-${EP}-portrait.mp4`)
const poster = join(OUT, 'poster.png')
const side = join(OUT, 'bgm_raw.wav.json')

const facts = {
  episode: EPISODE,
  title_zh: ep.title_zh,
  durations_s: {},
  resolutions: {},
  poster_px: null,
  languages: langs,
  items,
  phrases: items * langs,
  bgm: null,
}
for (const [k, p] of [['landscape', landscape], ['portrait', portrait]]) {
  if (!existsSync(p)) continue
  facts.durations_s[k] = Math.round(dur(p) * 10) / 10
  facts.resolutions[k] = size(p).join('×')
}
if (existsSync(poster)) facts.poster_px = size(poster).join('×')
if (existsSync(side)) {
  const s = JSON.parse(readFileSync(side, 'utf8'))
  facts.bgm = {
    bed_rms_dbfs: s.measured?.rms_dbfs ?? null,
    suggested_gain: s.suggested_gain ?? null,
    gain_basis: s.gain_basis ?? null,
    tonal_check: s.tonal_check ?? null,
  }
}

mkdirSync(join(OUT, 'publish'), { recursive: true })
writeFileSync(join(OUT, 'publish', 'facts.json'), JSON.stringify(facts, null, 1) + '\n', 'utf8')
console.log(JSON.stringify(facts, null, 1))
