// gen_audio.mjs —— 每语种头条旁白（core.tts 内容寻址缓存合成）→ audio/<locale>.mp3
//
// 输入：<outDir>/items.json（build_news 写好台账后调用本脚本）
// 输出：audio/<locale>.mp3 + audio/<locale>.json（时长/词数/文本），并回写台账
//       editions[].audio = { ok, file, duration, error } 与 counts.audioOk/audioFailed。
//
// 声线：从 personas/ 班底数据现取该 locale 的 voiceId/rate/pitch（零备选语种下架
// 即显式失败，禁止静默换音色）。阿拉伯语 / 希伯来语 TTS 输入去 harakat / niqqud
// （否则朗读把元音符号念出来——karaoke-video 的既有教训）。
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { synthCached, voiceParams, data } from '../../../packages/core/src/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..', '..', '..')

/** 去阿拉伯语 harakat / 希伯来语 niqqud（含 tatweel）。 */
export function stripDiacritics(text) {
  return String(text ?? '')
    .replace(/[\u0591-\u05C7\u05F3\u05F4]/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 句末标点（让 TTS 在条目之间有停顿）。 */
function endPunct(langId) {
  if (langId === 'ja') return '。'
  if (langId === 'hi') return '।'
  return '.'
}

/**
 * 构建某语种旁白文本：取该语种前 max 条（跨国家按页面顺序），逐条读标题 +
 * 目标语摘要（若有）。纯目标语（中文对照不进音频）。
 */
export function buildNarration(items, { max = 5, langId } = {}) {
  const picked = items.slice(0, max)
  const parts = picked.map((it) => {
    const title = String(it.title ?? '').trim()
    const sum = String(it.summaryNative ?? '').trim()
    const t = /[.!?。！？।]$/.test(title) ? title : title + endPunct(langId)
    return sum ? `${t} ${sum}` : t
  })
  const text = stripDiacritics(parts.join(' '))
  return { text, picked }
}

/** 从 personas.json 现取该 locale 的声线（优先 female+steady，其次 female，其次任意）。 */
export function voiceForLocale(locale) {
  const all = Object.values(data.personas())
  const own = all.filter((p) => p.locale === locale)
  if (!own.length) throw new Error(`personas.json 无 ${locale} 语种声线`)
  const pick = own.find((p) => p.gender === 'female' && p.energy === 'steady')
    ?? own.find((p) => p.gender === 'female') ?? own[0]
  const v = pick.voice ?? {}
  if (!v.voiceId) throw new Error(`${locale} 的声线缺 voiceId`)
  return { personaId: pick.id, voiceId: v.voiceId, rate: v.rate ?? '+0%', pitch: v.pitch ?? '+0Hz' }
}

/** 对所有缺失/需重算的语种生成音频，并回写台账。返回更新后的台账。 */
export async function generateAudio(outDir, { cacheDir, langs = null, max = 5 } = {}) {
  const ledgerPath = join(outDir, 'items.json')
  const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  const audioDir = join(outDir, 'audio')
  mkdirSync(audioDir, { recursive: true })
  const cache = cacheDir ?? join(ROOT, 'examples', 'objective-news', '_tts-cache')
  for (const ed of ledger.editions) {
    if (langs && !langs.includes(ed.langId)) continue
    const file = `audio/${ed.locale}.mp3`
    try {
      const items = ed.countries.flatMap((c) => c.items ?? [])
      if (!items.length) {
        ed.audio = { ok: false, file, duration: null, error: '本期无条目' }
        writeFileSync(join(outDir, `audio/${ed.locale}.json`), JSON.stringify({ ok: false, error: '本期无条目' }, null, 1), 'utf8')
        continue
      }
      const { text, picked } = buildNarration(items, { max, langId: ed.langId })
      const v = voiceForLocale(ed.locale)
      const [rate, pitch] = voiceParams(v.rate, v.pitch)
      const hit = await synthCached(text, v.voiceId, rate, pitch, cache)
      copyFileSync(hit.mp3, join(outDir, file))
      ed.audio = { ok: true, file, duration: Number(hit.duration.toFixed(2)), error: null }
      writeFileSync(join(outDir, `audio/${ed.locale}.json`), JSON.stringify({
        ok: true, file, voice: v, personaId: v.personaId, duration: hit.duration,
        words: hit.words?.length ?? 0, items: picked.length, text,
      }, null, 1), 'utf8')
      console.log(`[objective-news] 音频 ${ed.locale} OK (${hit.duration.toFixed(1)}s, ${picked.length} 条, ${hit.state})`)
    } catch (e) {
      ed.audio = { ok: false, file, duration: null, error: String(e?.message ?? e).slice(0, 120) }
      console.log(`[objective-news] 音频 ${ed.locale} 失败：${ed.audio.error}`)
    }
  }
  ledger.counts.audioOk = ledger.editions.filter((e) => e.audio?.ok).length
  ledger.counts.audioFailed = ledger.editions.filter((e) => !e.audio?.ok).length
  writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2), 'utf8')
  return ledger
}

// ── CLI ──
function isMainModule() {
  const entry = process.argv[1]
  if (!entry) return false
  try { return pathToFileURL(resolve(entry)).href === import.meta.url } catch { return false }
}
const isMain = isMainModule()
if (isMain) {
  const args = process.argv.slice(2)
  const argOf = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null }
  const dir = argOf('--dir')
  if (!dir) {
    console.error('[objective-news] 用法：node --import tsx gen_audio.mjs --dir <产物目录> [--langs en,de] [--max 5] [--cache <缓存目录>]')
    process.exit(2)
  }
  const outDir = resolve(ROOT, dir)
  if (!existsSync(join(outDir, 'items.json'))) {
    console.error(`[objective-news] 找不到台账：${join(outDir, 'items.json')}`)
    process.exit(2)
  }
  const langsArg = argOf('--langs')
  try {
    await generateAudio(outDir, {
      cacheDir: argOf('--cache') ? resolve(ROOT, argOf('--cache')) : undefined,
      langs: langsArg ? langsArg.split(',') : null,
      max: Number(argOf('--max') ?? 5),
    })
  } catch (e) {
    console.error('[objective-news] 音频生成失败：', e?.stack ?? e)
    process.exit(1)
  }
}
