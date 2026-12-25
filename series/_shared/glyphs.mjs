// series/_shared/glyphs.mjs — 12 语种系列共用的逐字着色与字体子集收敛工具。
// 取代 foodnames / fruit-vocab-series / phrase-series 三处拷贝的着色规则与收敛循环。
import { writeFileSync } from 'node:fs'

import { audit_charset } from '../../packages/poster/src/index.ts'

export const VOWELS = {
  latin: 'aeiouyáàâäéèêëíìîïóòôöúùûüýÿæœāēīōū',
  cyrillic: 'аеёиоуыэюяАЕЁИОУЫЭЮЯ',
  greek: 'αεηιουωάέήίόύώΑΕΗΙΟΥΩ',
}
export const KANA_VOWEL = 'あいうえおアイウエオゐゑ'
export const AR_VOWEL = 'اويىء'
export const HE_VOWEL = 'אהעוי'
export const DEVA_MATRA = /[ऺ-ॏ॑-ॗॢॣ]/u

export const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function runs(word, vowelSet) {
  const out = []
  for (const ch of word) {
    const cls = vowelSet.includes(ch) ? 'v' : 'c'
    const last = out[out.length - 1]
    if (last && last.cls === cls) last.text += ch
    else out.push({ cls, text: ch })
  }
  return out
}

export function kanaRuns(word) {
  const out = []
  for (const ch of word) {
    const cls = ch === 'ー' ? 'n' : KANA_VOWEL.includes(ch) ? 'v' : /[ぁ-ゖァ-ヺ]/.test(ch) ? 'cv' : null
    const last = out[out.length - 1]
    if (cls !== null && last && last.cls === cls) last.text += ch
    else out.push({ cls, text: ch })
  }
  return out
}

export function overlayRuns(word, isVowelCarrier) {
  const top = []
  for (const ch of word) {
    const cls = isVowelCarrier(ch) ? 't' : 'c'
    const last = top[top.length - 1]
    if (last && last.cls === cls) last.text += ch
    else top.push({ cls, text: ch })
  }
  return top
}

export function spans(segs) {
  return segs.map((s) => (s.cls === null ? escHtml(s.text) : `<span class="${s.cls}">${escHtml(s.text)}</span>`)).join('')
}

/** 给定文字系与词串，生成逐字着色 HTML（支持韩语补丁/融合音节与三语两行叠印）。 */
export function scriptWordHtml(script, t, { koPatches = true, koFused = new Set() } = {}) {
  switch (script) {
    case 'sc':
      return `<span class="zi"><span class="hz">${escHtml(t)}</span></span>`
    case 'ko':
    case 'kr':
      return [...t]
        .map((s) => (!koPatches || koFused.has(s)
          ? `<span class="ksyl cv">${escHtml(s)}</span>`
          : `<span class="ksyl k${s.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}">${escHtml(s)}</span>`))
        .join('')
    case 'ar': {
      const top = overlayRuns(t, (c) => AR_VOWEL.includes(c))
      return `<span class="stack f-ar" dir="rtl"><span class="lay" dir="rtl" aria-hidden="true" style="color:var(--vowel)">${escHtml(t)}</span><span class="top" dir="rtl">${spans(top)}</span></span>`
    }
    case 'he': {
      const top = overlayRuns(t, (c) => HE_VOWEL.includes(c))
      return `<span class="stack f-he" dir="rtl"><span class="lay v" dir="rtl" aria-hidden="true">${escHtml(t)}</span><span class="top" dir="rtl">${spans(top)}</span></span>`
    }
    case 'deva': {
      const top = overlayRuns(t, (c) => DEVA_MATRA.test(c))
      return `<span class="stack f-deva"><span class="lay v" aria-hidden="true">${escHtml(t)}</span><span class="top">${spans(top)}</span></span>`
    }
    case 'jp':
      return spans(kanaRuns(t))
    case 'latin':
      return spans(runs(t, VOWELS.latin))
    case 'cyrillic':
      return spans(runs(t, VOWELS.cyrillic))
    case 'greek':
      return spans(runs(t, VOWELS.greek))
    default:
      return escHtml(t)
  }
}

/** 迭代调用 audit_charset 直到全部 HTML 源文件的字体子集收敛；不收敛直接退出 1。 */
export function convergeFonts(htmlPaths, fontsPath, spec, { maxRounds = 20 } = {}) {
  writeFileSync(fontsPath, JSON.stringify(spec, null, 1) + '\n', 'utf8')
  for (const src of htmlPaths) {
    for (let round = 0; round < maxRounds; round++) {
      const [missing] = audit_charset.check(src, fontsPath)
      if (missing.length === 0) break
      for (const { fam, ch } of missing) {
        const e = spec.find((x) => x.family === fam)
        if (e && !e.text.includes(ch)) e.text += ch
      }
      writeFileSync(fontsPath, JSON.stringify(spec, null, 1) + '\n', 'utf8')
    }
    const [missing, counts] = audit_charset.check(src, fontsPath)
    if (missing.length > 0) {
      console.error(`✖ 字体子集未收敛：${src}`)
      for (const m of missing.slice(0, 20)) console.error(`  ${m.fam}: '${m.ch}' ${m.code}`)
      process.exit(1)
    }
    console.log(`${src.split(/[\\/]/).pop()}：子集收敛 ${JSON.stringify(counts)}`)
  }
}
