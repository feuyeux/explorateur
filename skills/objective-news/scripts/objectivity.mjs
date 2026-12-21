// objectivity.mjs —— 客观性判据（确定性、可机检，不依赖模型）
//
// 「客观」在本产线里落成四条可判定的东西：
//   1. 选稿：每国信源 ≥2 家（不够的国如实少列），国营/公共/流亡/聚合源在版面标注立场；
//   2. 呈现：摘要只述事实（谁/何时/何地/做了什么），不许出现「内容为…/报道聚焦…/
//      This article…」这类以载体自身为视角的句子（metaPerspective）；
//   3. 数字可溯：摘要里的每个数字必须在原文逐字/等价出现（grounded）；
//   4. 留白：摘要不合格就留空，只显示原文标题（displaySummaries），不拿容器句凑数。

/** 退化摘要：去掉空白与标点后几乎没有实词 = 模型在硬编。 */
export function degenerate(text) {
  const s = String(text ?? '').replace(/[\s\p{P}\p{S}]/gu, '')
  return s.length < 3
}

/**
 * 载体式主语（信源视角）：句首是「内容/报道/本文/该文章/This article…」在描述自己。
 * 锚在句首或子句开头，不抓捕「OpenAI 介绍了新模型」这类正经摘要。
 */
const CONTAINER_PATTERNS = [
  { id: 'content-subject', re: /^内容(?:为|是|围绕|聚焦|介绍|讲述|探讨|关于|包含|涉及|主要|讲)/ },
  { id: 'report-subject', re: /^(?:报道|报导|文章|稿件|研究)(?:聚焦|介绍|讲述|探讨|讨论|关注|涵盖|梳理|总结)/ },
  { id: 'this-text-subject', re: /^(?:本文|本篇)(?:介绍|讲述|探讨|讨论|聚焦|主要|梳理|总结)/ },
  { id: 'that-article-subject', re: /^这篇(?:文章|报道|分享|帖子|内容|研究)?(?:介绍|讲述|探讨|讨论|聚焦|主要|讲|梳理|总结)/ },
  { id: 'a-article-subject', re: /^该(?:文章|报道|文|帖子|分享|内容|研究)(?:介绍|讲述|探讨|讨论|聚焦|主要|讲|梳理|总结)/ },
  { id: 'en-container-subject', re: /^(?:this|the)\s+(?:article|post|blog\s*post|piece|paper|study|report)\s+(?:discusses|describes|introduces|covers|explains|presents|talks\s+about)/i },
  { id: 'agenda-subject', re: /^(?:议题|主题|话题|栏目)(?:为|是|叫)/ },
  { id: 'agenda-of', re: /(?:的)?议题(?:为|是|叫)/ },
]

const WHOLE_ONLY_PATTERNS = [
  { id: 'agenda-title', re: /^(?:标题|篇名|题目)(?:为|是|叫)/ },
]

const META_PATTERNS = [
  { id: 'score-and-comments', re: /\d+\s*分\s*\d+\s*(?:条)?评论/ },
  { id: 'view-count', re: /\d+\s*(?:次)?(?:浏览量|阅读量|点击量|观看量)/ },
  { id: 'rss-tail', re: /(?:相关议题|相关分享|相关报道)$/ },
]

/** 判定一段文本是不是「信源视角的元描述」→ { hit, id }。 */
export function metaPerspective(text) {
  const s = String(text ?? '').trim()
  if (!s) return { hit: false, id: null }
  for (const p of CONTAINER_PATTERNS) if (p.re.test(s)) return { hit: true, id: p.id }
  for (const p of WHOLE_ONLY_PATTERNS) if (p.re.test(s)) return { hit: true, id: p.id }
  for (const p of META_PATTERNS) if (p.re.test(s)) return { hit: true, id: p.id }
  for (const clause of s.split(/[，,；;。.]/)) {
    const c = clause.trim()
    if (!c) continue
    for (const p of CONTAINER_PATTERNS) if (p.re.test(c)) return { hit: true, id: p.id }
  }
  return { hit: false, id: null }
}

/** 原始素材能不能写成摘要。 */
export function usableMaterial(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return { ok: false, reason: 'empty' }
  if (degenerate(s)) return { ok: false, reason: 'empty' }
  const m = metaPerspective(s)
  if (m.hit) return { ok: false, reason: m.id }
  return { ok: true, reason: null }
}

/**
 * 台账与页面共用的摘要选取口径（两端必须同一函数）：
 *   中文对照优先中文摘要 summaryZh；被拒/缺失时退为中文标题直译 titleZh（保证每条都有中文对照）。
 * 合格则显示，不合格返回空串（留白）。
 */
export function displaySummaries(item) {
  const pick = (v) => {
    const s = String(v ?? '').trim()
    if (!s || degenerate(s) || metaPerspective(s).hit) return ''
    return s
  }
  const zh = pick(item?.summaryZh) || pick(item?.titleZh)
  return { native: pick(item?.summaryNative), zh }
}

// ─────────────────────────────────────────────────────── 数字可溯（grounded）

const SCALE_WORDS = new Map([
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
const SCALE_LETTERS = new Map([['k', 3], ['m', 6], ['b', 9], ['t', 12]])
// 量级词支持复合量级（中文「万亿」= 10^12、韩语「천만」= 10^7）与多语种常用缩写——
// 实测日语「150兆円」→「150万亿日元」、俄语「34,9 тыс.」→「3.49万」、韩语「5천만원」→「5000万韩元」
// 在对账时对不上（2026-12-21）。数值串支持欧式小数逗号（34,9 = 34.9）。
const NUM_TOKEN = /(\d{1,3}(?:,\d{3})+|\d+(?:[.,]\d+)?)([ \t\-–—/]*)(thousand|million|billion|trillion|mila|mille|milioni|miliardo|miliardi|тыс|млн|млрд|трлн|[천만억조]+|हज़ार|हजार|लाख|करोड़|ألف|الف|مليون|مليار|אלף|מיליון|מיליארד|χιλ|εκατ|δισ|[kmbtKM]|[亿億万萬兆千]+)?/gi

/** 分位符归一：千分位逗号与空格（含 NBSP / 窄空格）都去掉——俄语「1 696」/ 法语「1 000」。 */
function stripGrouping(s) {
  let t = String(s ?? '')
  for (let i = 0; i < 3; i++) {
    t = t.replace(/(\d)[,\u00A0\u202F\u2009 ](\d{3})(?=\D|$)/g, '$1$2')
  }
  return t
}

function scaled(raw, pow) {
  const [intPart, fracPartRaw = ''] = String(raw).split('.')
  const fracPart = fracPartRaw.slice(0, pow)
  const digits = BigInt(intPart + fracPart)
  const exp = pow - fracPart.length
  return (digits * 10n ** BigInt(exp)).toString()
}

/** 抽出数值 token：{ raw, value, hasScale, index }。 */
export function numericTokens(text) {
  const out = []
  const s = String(text ?? '')
  const re = new RegExp(NUM_TOKEN.source, 'gi')
  let m
  while ((m = re.exec(s)) !== null) {
    let raw = stripGrouping(m[1])
    if (raw.includes(',')) raw = raw.replace(',', '.')
    const word = m[3]
    let pow = 0
    if (word) {
      const lw = word.toLowerCase()
      if (SCALE_WORDS.has(lw)) pow = SCALE_WORDS.get(lw)
      else if (SCALE_LETTERS.has(lw) && word.length === 1) pow = SCALE_LETTERS.get(lw)
      else if (/^[亿億万萬兆千]+$/.test(word) || /^[천만억조]+$/.test(word)) {
        // 复合量级（中文 万亿 / 韩语 천만）：按位相连相乘（指数相加）
        pow = [...word].reduce((n, ch) => n + (SCALE_WORDS.get(ch) ?? 0), 0)
      }
    }
    out.push({ raw, value: pow > 0 ? scaled(raw, pow) : raw, hasScale: pow > 0, index: m.index })
  }
  return out
}

// 12 个语种的月份名——按 1..12 分键，每键是该语种该月的各种写法（主格/属格、
// 带不带重音）——中文「N 月」允许对账到原文对应语种的月份名
// （2026-12-21 实测 10 条未改写里 8 条死于月份不等价）。
// 用对象而非数组：变体多寡不同，数组下标会错位（实测踩过）。
const MONTHS = {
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

function sourceHasMonth(src, n, langId) {
  const names = [...(MONTHS[langId]?.[n] ?? []), ...(MONTHS.en[n] ?? [])]
  const lower = src.toLowerCase()
  return names.some((name) => src.includes(name) || lower.includes(name))
}

/**
 * 数字对账：模型输出里的每个数字都必须在原文（标题 + 摘要）里找到。
 * 精确等值：逐字符出现，或带量级的精确数值相等（22 亿 == $2.2B、「150万亿」==「150兆」）。
 * 量级写错（177B 说成 177 亿）仍然被抓。
 * 中文「N 月」允许对账到原文对应语种的月份名（只豁免紧跟月字的那一次 token）。
 * 多语种量级词（印地语 लाख/करोड़ 等）不在词表 → 保守判不合格。
 */
export function grounded(text, sourceText, { langId = null } = {}) {
  // 「triple-0」是英语里对报警号码 000 的文字写法，等价于数字 000（2026-12-21 实测）
  const src = String(sourceText ?? '').replace(/\btriple[- ]0\b/gi, '000')
  const srcNorm = stripGrouping(src)
  const srcValues = new Set(numericTokens(src).map((t) => t.value))
  const s = String(text ?? '')
  const monthIdx = new Set()
  const monthRe = /(\d{1,2})\s*月/g
  let mm
  while ((mm = monthRe.exec(s)) !== null) {
    const n = Number(mm[1])
    if (n >= 1 && n <= 12 && sourceHasMonth(src, n, langId)) monthIdx.add(mm.index)
  }
  // 月份区间「1—11月」：两端数字都允许对账到原文月份（январе-ноябре）
  const rangeRe = /(\d{1,2})\s*[-–—~至到]\s*(\d{1,2})\s*月/dg
  let rm
  while ((rm = rangeRe.exec(s)) !== null) {
    const a = Number(rm[1])
    const b = Number(rm[2])
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12 && sourceHasMonth(src, a, langId) && sourceHasMonth(src, b, langId)) {
      monthIdx.add(rm.indices[1][0])
      monthIdx.add(rm.indices[2][0])
    }
  }
  const missing = []
  for (const t of numericTokens(s)) {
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
