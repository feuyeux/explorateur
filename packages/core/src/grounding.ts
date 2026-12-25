// grounding.ts — 摘要客观性判定与多语种精确数字对账（library 模块）。
//
// 合并自 ai-daily（content.mjs + curate.mjs）与 objective-news（objectivity.mjs）的
// 两份同类判定，统一为单一事实源：
//   · degenerate()      — 退化摘要（去标点后几乎无实词）
//   · metaPerspective() — 载体视角 / 信源主语 / 抓取元信息
//   · usableMaterial()  — 原始素材是否具备可写摘要的实质内容
//   · numericTokens()   — 12 语种量级词、复合量级（万亿/천만）、欧式小数逗号、空格千分位
//   · grounded()        — 精确数值对账 + 12 语种月份名/中文月份名/月份区间（按位置豁免）

export interface MetaHit {
  hit: boolean
  id: string | null
}

export interface MetaPerspectiveOptions {
  /** 可选：领域特定的「媒体/信源名当主语」正则（如 InfoQ中文呈现…）。 */
  sourceSubjectRe?: RegExp | null
  /** 是否检查「当前 N 分」热度尾巴（默认 true）。 */
  checkCurrentScore?: boolean
  /** 子句切分正则（默认中英文逗号/分号/句号）。 */
  clauseSplitRe?: RegExp
}

export interface NumericToken {
  raw: string
  value: string
  hasScale: boolean
  index: number
}

export interface GroundedResult {
  ok: boolean
  missing: string[]
}

/** 退化摘要：去掉空白与标点后几乎没有实词 = 模型在硬编。 */
export function degenerate(text: unknown): boolean {
  const s = String(text ?? '').replace(/[\s\p{P}\p{S}]/gu, '')
  return s.length < 3
}

const CONTAINER_PATTERNS: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'content-subject', re: /^内容(?:为|是|围绕|聚焦|介绍|讲述|探讨|关于|包含|涉及|主要|讲)/ },
  { id: 'report-subject', re: /^(?:报道|报导|文章|稿件|研究)(?:聚焦|介绍|讲述|探讨|讨论|关注|涵盖|梳理|总结)/ },
  { id: 'this-text-subject', re: /^(?:本文|本篇)(?:介绍|讲述|探讨|讨论|聚焦|主要|梳理|总结)/ },
  { id: 'that-article-subject', re: /^这篇(?:文章|报道|分享|帖子|内容|研究)?(?:介绍|讲述|探讨|讨论|聚焦|主要|讲|梳理|总结)/ },
  { id: 'a-article-subject', re: /^该(?:文章|报道|文|帖子|分享|内容|研究)(?:介绍|讲述|探讨|讨论|聚焦|主要|讲|梳理|总结)/ },
  { id: 'en-container-subject', re: /^(?:this|the)\s+(?:article|post|blog\s*post|piece|paper|study|report)\s+(?:discusses|describes|introduces|covers|explains|presents|talks\s+about)/i },
  { id: 'agenda-subject', re: /^(?:议题|主题|话题|栏目)(?:为|是|叫)/ },
  { id: 'agenda-of', re: /(?:的)?议题(?:为|是|叫)/ },
]

const WHOLE_ONLY_PATTERNS: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'agenda-title', re: /^(?:标题|篇名|题目)(?:为|是|叫)/ },
]

const BASE_META_PATTERNS: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'score-and-comments', re: /\d+\s*分\s*\d+\s*(?:条)?评论/ },
  { id: 'view-count', re: /\d+\s*(?:次)?(?:浏览量|阅读量|点击量|观看量)/ },
  { id: 'rss-tail', re: /(?:相关议题|相关分享|相关报道)$/ },
]

const CURRENT_SCORE_PATTERN = { id: 'current-score', re: /当前\s*\d+\s*分/ }

/** 判定一段文本是不是「信源/容器视角的元描述」→ { hit, id }。 */
export function metaPerspective(text: unknown, opts: MetaPerspectiveOptions = {}): MetaHit {
  const s = String(text ?? '').trim()
  if (!s) return { hit: false, id: null }
  const { sourceSubjectRe = null, checkCurrentScore = true, clauseSplitRe = /[，,；;。.]/ } = opts

  for (const p of CONTAINER_PATTERNS) if (p.re.test(s)) return { hit: true, id: p.id }
  for (const p of WHOLE_ONLY_PATTERNS) if (p.re.test(s)) return { hit: true, id: p.id }
  if (sourceSubjectRe?.test(s)) return { hit: true, id: 'source-subject' }
  for (const p of BASE_META_PATTERNS) if (p.re.test(s)) return { hit: true, id: p.id }
  if (checkCurrentScore && CURRENT_SCORE_PATTERN.re.test(s)) return { hit: true, id: CURRENT_SCORE_PATTERN.id }

  for (const clause of s.split(clauseSplitRe)) {
    const c = clause.trim()
    if (!c) continue
    for (const p of CONTAINER_PATTERNS) if (p.re.test(c)) return { hit: true, id: p.id }
    if (sourceSubjectRe?.test(c)) return { hit: true, id: 'source-subject' }
  }
  return { hit: false, id: null }
}

/** 原始素材能不能写成摘要。 */
export function usableMaterial(raw: unknown, opts: MetaPerspectiveOptions = {}): { ok: boolean; reason: string | null } {
  const s = String(raw ?? '').trim()
  if (!s || degenerate(s)) return { ok: false, reason: 'empty' }
  const m = metaPerspective(s, opts)
  if (m.hit) return { ok: false, reason: m.id }
  return { ok: true, reason: null }
}

// ─────────────────────────────────────────────────────── 数字可溯（grounded）

const SCALE_WORDS = new Map<string, number>([
  ['thousand', 3], ['million', 6], ['billion', 9], ['trillion', 12],
  ['тыс', 3], ['млн', 6], ['млрд', 9], ['трлн', 12],
  ['mila', 3], ['mille', 3], ['milioni', 6], ['miliardo', 9], ['miliardi', 9],
  ['천', 3], ['만', 4], ['억', 8], ['조', 12],
  ['हज़ार', 3], ['हजार', 3], ['लाख', 5], ['करोड़', 7],
  ['ألف', 3], ['الف', 3], ['مليون', 6], ['مليار', 9],
  ['אלף', 3], ['מיליון', 6], ['מיליארד', 9],
  ['χιλ', 3], ['εκατ', 6], ['δισ', 9],
  ['千', 3], ['万', 4], ['萬', 4], ['亿', 8], ['億', 8], ['兆', 12],
])

const SCALE_LETTERS = new Map<string, number>([['k', 3], ['m', 6], ['b', 9], ['t', 12]])

const SCALE_TAIL = '(?:thousand|million|billion|trillion|mila|mille|milioni|miliardo|miliardi|тыс|млн|млрд|трлн|[천만억조]+|हज़ार|हजार|लाख|करोड़|ألف|الف|مليون|مليار|אלף|מיליון|מיליארד|χιλ|εκατ|δισ|[kmbtKM]|[亿億万萬兆千]+)'
const NUM_TOKEN_SOURCE =
  `(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?|\\d+,\\d+(?=[ \\t\\-–—/]*${SCALE_TAIL}))([ \\t\\-–—/]*)(${SCALE_TAIL})?`
const NUM_TOKEN_EU_SOURCE =
  `(\\d{1,3}(?:,\\d{3})+|\\d+(?:[.,]\\d+)?)([ \\t\\-–—/]*)(${SCALE_TAIL})?`
const EU_DECIMAL_LANGS = new Set(['de', 'fr', 'es', 'ru', 'el', 'it'])

/** 分位符归一：千分位逗号与空格（含 NBSP / 窄空格）都去掉——俄语「1 696」/ 法语「1 000」。 */
export function stripGrouping(s: unknown): string {
  let t = String(s ?? '')
  for (let i = 0; i < 3; i++) {
    t = t.replace(/(\d)[,\u00A0\u202F\u2009 ](\d{3})(?=\D|$)/g, '$1$2')
  }
  return t
}

function scaled(raw: string, pow: number): string {
  const [intPart = '0', fracPartRaw = ''] = String(raw).split('.')
  const fracPart = fracPartRaw.slice(0, pow)
  const digits = BigInt(intPart + fracPart)
  const exp = pow - fracPart.length
  return (digits * 10n ** BigInt(exp)).toString()
}

/** 从文本抽取数值 token（精确整数字符串；支持 12 语种量级与复合量级）。 */
export function numericTokens(text: unknown, opts: { decimalComma?: boolean } = {}): NumericToken[] {
  const out: NumericToken[] = []
  const s = String(text ?? '')
  const re = new RegExp(opts.decimalComma ? NUM_TOKEN_EU_SOURCE : NUM_TOKEN_SOURCE, 'gi')
  let m: RegExpExecArray | null
  while ((m = re.exec(s)) !== null) {
    let raw = stripGrouping(m[1]!)
    if (raw.includes(',')) raw = raw.replace(',', '.')
    const word = m[3]
    let pow = 0
    if (word) {
      const lw = word.toLowerCase()
      if (SCALE_WORDS.has(lw)) pow = SCALE_WORDS.get(lw)!
      else if (SCALE_LETTERS.has(lw) && word.length === 1) pow = SCALE_LETTERS.get(lw)!
      else if (/^[亿億万萬兆千]+$/.test(word) || /^[천만억조]+$/.test(word)) {
        pow = [...word].reduce((n, ch) => n + (SCALE_WORDS.get(ch) ?? 0), 0)
      }
    }
    out.push({ raw, value: pow > 0 ? scaled(raw, pow) : raw, hasScale: pow > 0, index: m.index })
  }
  return out
}

const MONTH_CN: readonly string[] = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']

const MONTHS: Record<string, Record<number, readonly string[]>> = {
  en: { 1: ['january'], 2: ['february'], 3: ['march'], 4: ['april'], 5: ['may'], 6: ['june'], 7: ['july'], 8: ['august'], 9: ['september'], 10: ['october'], 11: ['november'], 12: ['december'] },
  de: { 1: ['januar'], 2: ['februar'], 3: ['märz', 'maerz'], 4: ['april'], 5: ['mai'], 6: ['juni'], 7: ['juli'], 8: ['august'], 9: ['september'], 10: ['oktober'], 11: ['november'], 12: ['dezember'] },
  fr: { 1: ['janvier'], 2: ['février', 'fevrier'], 3: ['mars'], 4: ['avril'], 5: ['mai'], 6: ['juin'], 7: ['juillet'], 8: ['août', 'aout'], 9: ['septembre'], 10: ['octobre'], 11: ['novembre'], 12: ['décembre', 'decembre'] },
  es: { 1: ['enero'], 2: ['febrero'], 3: ['marzo'], 4: ['abril'], 5: ['mayo'], 6: ['junio'], 7: ['julio'], 8: ['agosto'], 9: ['septiembre', 'setiembre'], 10: ['octubre'], 11: ['noviembre'], 12: ['diciembre'] },
  ru: { 1: ['января', 'январь', 'январе'], 2: ['февраля', 'февраль', 'феврале'], 3: ['марта', 'март', 'марте'], 4: ['апреля', 'апрель', 'апреле'], 5: ['мая', 'май', 'мае'], 6: ['июня', 'июнь', 'июне'], 7: ['июля', 'июль', 'июле'], 8: ['августа', 'август', 'августе'], 9: ['сентября', 'сентябрь', 'сентябре'], 10: ['октября', 'октябрь', 'октябре'], 11: ['ноября', 'ноябрь', 'ноябре'], 12: ['декабря', 'декабрь', 'декабре'] },
  el: { 1: ['ιανουαρίου', 'ιανουάριος'], 2: ['φεβρουαρίου', 'φεβρουάριος'], 3: ['μαρτίου', 'μάρτιος'], 4: ['απριλίου', 'απρίλιος'], 5: ['μαΐου', 'μάιος'], 6: ['ιουνίου', 'ιούνιος'], 7: ['ιουλίου', 'ιούλιος'], 8: ['αυγούστου', 'αύγουστος'], 9: ['σεπτεμβρίου', 'σεπτέμβριος'], 10: ['οκτωβρίου', 'οκτώβριος'], 11: ['νοεμβρίου', 'νοέμβριος'], 12: ['δεκεμβρίου', 'δεκέμβριος'] },
  hi: { 1: ['जनवरी'], 2: ['फरवरी', 'फ़रवरी'], 3: ['मार्च'], 4: ['अप्रैल'], 5: ['मई'], 6: ['जून'], 7: ['जुलाई'], 8: ['अगस्त'], 9: ['सितंबर', 'सितम्बर'], 10: ['अक्टूबर', 'अक्तूबर'], 11: ['नवंबर', 'नवम्बर'], 12: ['दिसंबर', 'दिसम्बर'] },
  ar: { 1: ['يناير'], 2: ['فبراير'], 3: ['مارس'], 4: ['أبريل', 'ابريل'], 5: ['مايو'], 6: ['يونيو'], 7: ['يوليو'], 8: ['أغسطس', 'اغسطس'], 9: ['سبتمبر'], 10: ['أكتوبر', 'اكتوبر'], 11: ['نوفمبر'], 12: ['ديسمبر'] },
  he: { 1: ['ינואר'], 2: ['פברואר'], 3: ['מרץ', 'מרס'], 4: ['אפריל'], 5: ['מאי'], 6: ['יוני'], 7: ['יולי'], 8: ['אוגוסט'], 9: ['ספטמבר'], 10: ['אוקטובר'], 11: ['נובמבר'], 12: ['דצמבר'] },
  ja: { 1: ['1月'], 2: ['2月'], 3: ['3月'], 4: ['4月'], 5: ['5月'], 6: ['6月'], 7: ['7月'], 8: ['8月'], 9: ['9月'], 10: ['10月'], 11: ['11月'], 12: ['12月'] },
  ko: { 1: ['1월'], 2: ['2월'], 3: ['3월'], 4: ['4월'], 5: ['5월'], 6: ['6월'], 7: ['7월'], 8: ['8월'], 9: ['9월'], 10: ['10월'], 11: ['11월'], 12: ['12월'] },
  it: { 1: ['gennaio'], 2: ['febbraio'], 3: ['marzo'], 4: ['aprile'], 5: ['maggio'], 6: ['giugno'], 7: ['luglio'], 8: ['agosto'], 9: ['settembre'], 10: ['ottobre'], 11: ['novembre'], 12: ['dicembre'] },
}

function sourceHasMonth(src: string, n: number, langId: string | null): boolean {
  const cn = MONTH_CN[n - 1]
  if (cn && src.includes(`${cn}月`)) return true
  const langNames = langId ? (MONTHS[langId]?.[n] ?? []) : []
  const enNames = MONTHS['en']?.[n] ?? []
  const lower = src.toLowerCase()
  for (const name of [...langNames, ...enNames]) {
    if (src.includes(name) || lower.includes(name)) return true
  }
  return false
}

/**
 * 精确数字对账：模型输出里的每个数字都必须在原文里找到（逐字符 / 精确量级等值 /
 * 紧跟「月」字的单次月份名等值）。按出现位置豁免月份，绝不按数值全局豁免。
 */
export function grounded(
  text: unknown,
  sourceText: unknown,
  opts: { langId?: string | null } = {},
): GroundedResult {
  const langId = opts.langId ?? null
  const decimalComma = Boolean(langId && EU_DECIMAL_LANGS.has(langId))
  const src = String(sourceText ?? '').replace(/\btriple[- ]0\b/gi, '000')
  const srcNorm = stripGrouping(src)
  const srcValues = new Set(numericTokens(src, { decimalComma }).map((t) => t.value))
  const s = String(text ?? '')

  const monthIdx = new Set<number>()
  const monthRe = /(\d{1,2})\s*月/g
  let mm: RegExpExecArray | null
  while ((mm = monthRe.exec(s)) !== null) {
    const n = Number(mm[1])
    if (n >= 1 && n <= 12 && sourceHasMonth(src, n, langId)) monthIdx.add(mm.index)
  }
  const rangeRe = /(\d{1,2})\s*[-–—~至到]\s*(\d{1,2})\s*月/dg
  let rm: RegExpExecArray | null
  while ((rm = rangeRe.exec(s)) !== null) {
    const a = Number(rm[1])
    const b = Number(rm[2])
    const indices = (rm as RegExpExecArray & { indices?: Array<[number, number]> }).indices
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12 && indices?.[1] && indices[2]
      && sourceHasMonth(src, a, langId) && sourceHasMonth(src, b, langId)) {
      monthIdx.add(indices[1][0])
      monthIdx.add(indices[2][0])
    }
  }

  const missing: string[] = []
  for (const t of numericTokens(s, { decimalComma })) {
    if (monthIdx.has(t.index)) continue
    if (t.hasScale) {
      if (srcValues.has(t.value)) continue
      missing.push(t.raw)
      continue
    }
    if (srcNorm.includes(t.raw)) continue
    if (srcValues.has(t.value)) continue
    missing.push(t.raw)
  }
  return { ok: missing.length === 0, missing }
}
