// tech-explainer.test.ts —— 技术图解解说视频产线的门禁（挂进 `pnpm verify`）
//
// 覆盖：
//   1. 判据反向验证（check_video selftest：好数据放行 + 19 个凿洞逐个被抓）
//   2. storyboard 归一化的硬规则（未知模板 / 字幕过长 / 章节倒序 / id 重复 / say 为空 /
//      开场 null 出现在章节之后 / hold 越界 / 章节过多 / 章节越界）
//   3. 舞台模板对账：TEMPLATES 20 个与 stage.html 里的 T.<name> = function 一一对应，
//      3D 模板（globe3d / tree3d）依赖的本地 three.js vendor 在位、WebGL 失能时有 2D 兜底
//   4. 随仓库交付的两份输入（正式演示项目 79 beats / 11 章、最小模板示例 3 beats）能直接
//      loadStoryboard → normalizeStoryboard 通过，且 facts 的每个 value 逐字落在引用 beat 里
//   5. 五支跨题材新片（assets/cross-topic/<slug>/ 的单文件 storyboard）归一化通过、facts 对账一致，
//      以及 versus 水印「CJK ghost 不换行 + 按字数缩字号」、本地字体栈「脚本字体显式列出」的防回归
import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

import { selftest } from '../scripts/check_video.mjs'
import { TEMPLATES, LIMITS, DEFAULTS, loadStoryboard, normalizeStoryboard, storyboardStats } from '../scripts/lib/storyboard.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const SKILL = join(HERE, '..')
const EXAMPLE_DIR = join(SKILL, 'assets', 'example', 'storyboard')
const EXAMPLE_FACTS = join(SKILL, 'assets', 'example', 'facts.json')
const TEMPLATE_SB = join(SKILL, 'assets', 'template', 'storyboard.json')
const TEMPLATE_FACTS = join(SKILL, 'assets', 'template', 'facts.json')
const STAGE_HTML = join(SKILL, 'assets', 'template', 'stage.html')
const THREE_VENDOR = join(SKILL, 'assets', 'template', 'vendor', 'three.min.js')
const CHECK_SCRIPT = join(SKILL, 'scripts', 'check_video.mjs')

function readJson(p: string) {
  return JSON.parse(readFileSync(p, 'utf8'))
}

/** 一条合法的 beat 样本，各用例只改坏一处。 */
function beat(over: Record<string, unknown> = {}) {
  return {
    id: 'b01', chapter: null, template: 'hero', kicker: '标题',
    say: '一句话。', caption: '一句话。', hold: 0.45, data: {}, source: '',
    ...over,
  }
}

function sbRaw(beats: unknown[], chapters = [{ id: 'ch1', label: '第一章' }]) {
  return { meta: { slug: 't' }, chapters, beats }
}

function errorsOf(raw: unknown) {
  return normalizeStoryboard(raw).errors.join('\n')
}

describe('tech-explainer-video 机检自检（反向验证）', () => {
  test('好数据放行 + 19 个凿洞全部被抓', async () => {
    const r = await selftest()
    expect(r.goodOk, `好数据必须 PASS，实际失败：${JSON.stringify(r.goodFailing || r.error)}`).toBe(true)
    const missed = r.cases.filter((c) => !c.caught).map((c) => c.name)
    expect(missed, `未被抓的凿洞：${missed.join(', ')}`).toEqual([])
    expect(r.cases.length).toBe(19)
    expect(r.allCaught).toBe(true)
  }, 240_000)

  test('机检脚本可单独跑（进程级退出码 0）', () => {
    const res = spawnSync(process.execPath, ['--import', 'tsx', CHECK_SCRIPT, '--self-test'], { encoding: 'utf8' })
    expect(res.status, (res.stdout || '') + (res.stderr || '')).toBe(0)
    expect(res.stdout).toContain('好数据 PASS')
    expect(res.stdout).toContain('全部 19 个凿洞被抓')
  }, 240_000)
})

describe('storyboard 归一化', () => {
  test('好样例：缺省字段补默认值，caption 默认等于 say', () => {
    const raw = sbRaw([
      beat({ id: 'b01' }),
      beat({ id: 'b02', chapter: 0, template: 'bullets', caption: undefined }),
    ])
    const r = normalizeStoryboard(raw)
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
    expect(r.storyboard.meta.fps).toBe(DEFAULTS.fps)
    expect(r.storyboard.meta.tts.voice).toBe(DEFAULTS.voice)
    expect(r.storyboard.beats[1].caption).toBe('一句话。')
    expect(r.storyboard.chapters).toEqual([{ id: 'ch1', label: '第一章' }])
  })

  test('未知模板被拒并列出可选模板', () => {
    const e = errorsOf(sbRaw([beat({ template: 'donut' })]))
    expect(e).toContain('未知模板 donut')
    expect(e).toContain('hero')
  })

  test('字幕超过 60 字被拒', () => {
    const long = '字'.repeat(LIMITS.maxCaptionChars + 1)
    expect(errorsOf(sbRaw([beat({ caption: long })]))).toContain('字幕过长')
    // caption 省略时退回 say，同样受同一上限约束
    expect(errorsOf(sbRaw([beat({ say: long, caption: undefined })]))).toContain('字幕过长')
  })

  test('章节倒序被拒', () => {
    const raw = sbRaw(
      [beat({ id: 'b01', chapter: 0 }), beat({ id: 'b02', chapter: 1 }), beat({ id: 'b03', chapter: 0 })],
      [{ id: 'ch1', label: '甲' }, { id: 'ch2', label: '乙' }],
    )
    expect(errorsOf(raw)).toContain('倒序')
  })

  test('开场 chapter=null 只能出现在第一章之前', () => {
    const raw = sbRaw([beat({ id: 'b01', chapter: 0 }), beat({ id: 'b02', chapter: null })])
    expect(errorsOf(raw)).toContain('chapter=null 只能出现在第一章之前')
  })

  test('id 重复被拒', () => {
    const raw = sbRaw([beat({ id: 'b01' }), beat({ id: 'b01', chapter: 0 })])
    expect(errorsOf(raw)).toContain('id 重复 b01')
  })

  test('id 非法 / say 为空 / say 过长被拒', () => {
    expect(errorsOf(sbRaw([beat({ id: 'Bad Id!' })]))).toContain('id 缺失或非法')
    expect(errorsOf(sbRaw([beat({ say: '   ' })]))).toContain('不能为空')
    expect(errorsOf(sbRaw([beat({ say: '啊'.repeat(LIMITS.maxSayChars + 1), caption: '短' })]))).toContain('say 过长')
  })

  test('hold 越界被拒', () => {
    expect(errorsOf(sbRaw([beat({ hold: 0 })]))).toContain('hold=0 超出')
    expect(errorsOf(sbRaw([beat({ hold: 9 })]))).toContain('hold=9 超出')
  })

  test('章节越界与章节过多被拒', () => {
    expect(errorsOf(sbRaw([beat({ chapter: 5 })]))).toContain('越界')
    const labels = Array.from({ length: LIMITS.maxChapters + 1 }, (_, i) => ({ id: `ch${i + 1}`, label: `章${i}` }))
    const beats = labels.map((_, i) => beat({ id: `b${String(i + 1).padStart(2, '0')}`, chapter: i }))
    expect(errorsOf(sbRaw(beats, labels))).toContain(`超过 ${LIMITS.maxChapters} 段`)
  })

  test('空 chapters / 空 beats 被拒', () => {
    expect(errorsOf(sbRaw([beat()], []))).toContain('chapters 为空')
    expect(errorsOf(sbRaw([]))).toContain('beats 为空')
  })
})

describe('舞台模板对账', () => {
  test('TEMPLATES 20 个且与 stage.html 的 T.<name> = function 一一对应', () => {
    expect(TEMPLATES.length).toBe(20)
    expect(new Set(TEMPLATES).size).toBe(20)
    const html = readFileSync(STAGE_HTML, 'utf8')
    const defined = [...html.matchAll(/T\.([a-zA-Z0-9]+)\s*=\s*function/g)].map((m) => m[1])
    for (const name of TEMPLATES) {
      expect(defined, `stage.html 缺模板 T.${name}`).toContain(name)
    }
    expect(defined.length).toBe(TEMPLATES.length)
  })

  test('3D 模板：本地 three.js vendor 在位、经典脚本引入、WebGL 失能有 2D 兜底（P16 防回归）', () => {
    // file:// 下 ES module 会被 CORS 拦，所以 three.js 必须是 vendored IIFE 经典脚本
    const vendor = readFileSync(THREE_VENDOR, 'utf8')
    expect(vendor.length).toBeGreaterThan(500_000)
    expect(vendor).toContain('REVISION')
    expect(vendor).toContain('"188"')
    const html = readFileSync(STAGE_HTML, 'utf8')
    expect(html).toContain('<script src="vendor/three.min.js">')
    expect(html).toContain('gl3Fallback')
    expect(html).toContain('preserveDrawingBuffer')
    expect(TEMPLATES).toContain('globe3d')
    expect(TEMPLATES).toContain('tree3d')
  })
})

describe('随仓库交付的输入能直接跑', () => {
  test('正式演示项目：目录形态 79 beats / 11 章 / 4351 字，归一化通过', () => {
    const raw = loadStoryboard(EXAMPLE_DIR)
    expect(raw.meta.slug).toBe('tech-explainer-video-2026')
    expect(raw.chapters.length).toBe(11)
    const r = normalizeStoryboard(raw)
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
    const st = storyboardStats(r.storyboard)
    expect(st.beats).toBe(79)
    expect(st.chapters).toBe(11)
    expect(st.chars).toBe(4351)
    // 开场段（chapter=null）只出现在最前，其余按章推进
    const firstInChapter = r.storyboard.beats.findIndex((b: { chapter: number | null }) => b.chapter !== null)
    expect(firstInChapter).toBeGreaterThan(0)
    for (const b of r.storyboard.beats.slice(firstInChapter)) {
      expect(b.chapter).not.toBeNull()
    }
    // 每章至少 1 条 beat
    for (let c = 0; c < 11; c++) {
      expect(r.storyboard.beats.some((b: { chapter: number | null }) => b.chapter === c), `第 ${c} 章没有 beat`).toBe(true)
    }
  })

  test('最小模板示例：单文件 3 beats / 2 章，归一化通过', () => {
    const raw = loadStoryboard(TEMPLATE_SB)
    const r = normalizeStoryboard(raw)
    expect(r.errors).toEqual([])
    expect(storyboardStats(r.storyboard)).toMatchObject({ beats: 3, chapters: 2 })
    expect(r.storyboard.beats.map((b: { chapter: number | null }) => b.chapter)).toEqual([null, 0, 1])
  })

  test('两份 facts.json 的每个 value 都逐字出现在它引用的 beat 里，且 source 非空', () => {
    for (const [label, sbPath, factsPath] of [
      ['模板示例', TEMPLATE_SB, TEMPLATE_FACTS],
      ['正式演示项目', EXAMPLE_DIR, EXAMPLE_FACTS],
    ] as const) {
      const r = normalizeStoryboard(loadStoryboard(sbPath))
      expect(r.errors, label).toEqual([])
      const byId = new Map(r.storyboard.beats.map((b: { id: string }) => [b.id, b]))
      const facts = readJson(factsPath) as Array<{ id: string; value: string; beats: string[]; source: string }>
      expect(facts.length, `${label} facts 为空`).toBeGreaterThan(0)
      const seen = new Set<string>()
      for (const f of facts) {
        expect(seen.has(f.id), `${label} facts id 重复：${f.id}`).toBe(false)
        seen.add(f.id)
        expect(f.value, `${label} ${f.id} 缺 value`).toBeTruthy()
        expect(String(f.source || '').trim(), `${label} ${f.id} 缺 source`).toBeTruthy()
        expect(Array.isArray(f.beats) && f.beats.length > 0, `${label} ${f.id} 缺 beats`).toBe(true)
        for (const bid of f.beats) {
          const b = byId.get(bid)
          expect(b, `${label} ${f.id} 引用了不存在的 beat ${bid}`).toBeTruthy()
          const hay = JSON.stringify(b)
          expect(hay.includes(f.value), `${label} ${f.id} 的 value「${f.value}」没有逐字出现在 ${bid} 里`).toBe(true)
        }
      }
    }
  })
})

describe('跨题材新片（通用性验证）', () => {
  // 输入归档在 skill 内（examples/ 被 .gitignore 整体忽略，当不了测试夹具）：
  // 五支都用「单文件 storyboard + 同目录 facts」形态，放 assets/cross-topic/<slug>/
  const CASES_DIR = join(SKILL, 'assets', 'cross-topic')
  const CASES = [
    { slug: 'ts-bun-explainer', beats: 33, chapters: 8, chars: 1505 },
    { slug: 'ide-cli-ade', beats: 33, chapters: 8, chars: 1599 },
    { slug: 'ww1-1914-1918', beats: 36, chapters: 9, chars: 2190 },
    { slug: 'writing-systems-12', beats: 36, chapters: 10, chars: 2710 },
    { slug: 'language-classification', beats: 35, chapters: 10, chars: 2866 },
  ] as const

  test('跨题材新片：单文件 storyboard 归一化通过，beat / 章节 / 字数锁定', () => {
    for (const c of CASES) {
      const r = normalizeStoryboard(loadStoryboard(join(CASES_DIR, c.slug, 'storyboard.json')))
      expect(r.errors, c.slug).toEqual([])
      expect(storyboardStats(r.storyboard), c.slug).toMatchObject({ beats: c.beats, chapters: c.chapters, chars: c.chars })
      // 开场段（chapter=null）只出现在最前，每章至少 1 条 beat
      const firstInChapter = r.storyboard.beats.findIndex((b: { chapter: number | null }) => b.chapter !== null)
      expect(firstInChapter, c.slug).toBeGreaterThan(0)
      for (const b of r.storyboard.beats.slice(firstInChapter)) expect(b.chapter, c.slug).not.toBeNull()
      for (let ch = 0; ch < c.chapters; ch++) {
        expect(r.storyboard.beats.some((b: { chapter: number | null }) => b.chapter === ch), `${c.slug} 第 ${ch} 章没有 beat`).toBe(true)
      }
    }
  })

  test('跨题材新片：facts 的 value 逐字出现在引用 beat 里，id 不重复且 source 非空', () => {
    for (const c of CASES) {
      const dir = join(CASES_DIR, c.slug)
      const r = normalizeStoryboard(loadStoryboard(join(dir, 'storyboard.json')))
      expect(r.errors, c.slug).toEqual([])
      const byId = new Map(r.storyboard.beats.map((b: { id: string }) => [b.id, b]))
      const facts = readJson(join(dir, 'facts.json')) as Array<{ id: string; value: string; beats: string[]; source: string }>
      expect(facts.length, `${c.slug} facts 为空`).toBeGreaterThan(0)
      const seen = new Set<string>()
      for (const f of facts) {
        expect(seen.has(f.id), `${c.slug} facts id 重复：${f.id}`).toBe(false)
        seen.add(f.id)
        expect(f.value, `${c.slug} ${f.id} 缺 value`).toBeTruthy()
        expect(String(f.source || '').trim(), `${c.slug} ${f.id} 缺 source`).toBeTruthy()
        expect(Array.isArray(f.beats) && f.beats.length > 0, `${c.slug} ${f.id} 缺 beats`).toBe(true)
        for (const bid of f.beats) {
          const b = byId.get(bid)
          expect(b, `${c.slug} ${f.id} 引用了不存在的 beat ${bid}`).toBeTruthy()
          expect(JSON.stringify(b).includes(f.value), `${c.slug} ${f.id} 的 value「${f.value}」没有逐字出现在 ${bid} 里`).toBe(true)
        }
      }
    }
  })

  test('versus 水印：CJK ghost 不换行且按字数缩字号（P13 防回归）', () => {
    const html = readFileSync(STAGE_HTML, 'utf8')
    expect(/\.vs-ghost\{[^}]*white-space:nowrap/.test(html)).toBe(true)
    expect(html.includes('gSize')).toBe(true)
    expect(html.includes('760 / ')).toBe(true)
  })

  test('本地字体栈：非拉丁脚本字体显式列在 --sans 里，且不放进会抢字形的族（P15 防回归）', () => {
    const html = readFileSync(STAGE_HTML, 'utf8')
    const m = html.match(/--sans:([^;]+);/)
    expect(m, 'stage.html 缺 --sans 定义').toBeTruthy()
    const stack = m![1]
    for (const fam of [
      'Segoe UI', 'Microsoft YaHei UI', 'Malgun Gothic', 'Yu Gothic UI', 'Noto Sans JP',
      'Nirmala UI', 'Leelawadee UI', 'Microsoft Himalaya', 'Ebrima', 'Myanmar Text', 'Mongolian Baiti', 'Sylfaen',
    ]) {
      expect(stack, `--sans 缺 ${fam}`).toContain(`"${fam}"`)
    }
    // 顺序：CJK 字体在韩文/日文字体之前（汉字与假名命中 YaHei，不被日文字体改字形）
    expect(stack.indexOf('"Microsoft YaHei UI"')).toBeLessThan(stack.indexOf('"Malgun Gothic"'))
    expect(stack.indexOf('"Microsoft YaHei UI"')).toBeLessThan(stack.indexOf('"Yu Gothic UI"'))
    // 会抢字形的族不进默认栈：Segoe UI Historic 抢 U+064E，Segoe UI Emoji 抢 ↻ / ☑
    expect(stack).not.toContain('Segoe UI Historic')
    expect(stack).not.toContain('Segoe UI Emoji')
    // --serif 的衬线兜底
    const sm = html.match(/--serif:([^;]+);/)
    expect(sm && sm[1], 'stage.html 缺 --serif 定义').toContain('Cambria Math')
    expect(sm && sm[1]).toContain('SimSun')
  })
})
