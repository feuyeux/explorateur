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
 * 合格则显示，不合格返回空串（留白）。
 */
export function displaySummaries(item) {
  const pick = (v) => {
    const s = String(v ?? '').trim()
    if (!s || degenerate(s) || metaPerspective(s).hit) return ''
    return s
  }
  return { native: pick(item?.summaryNative), zh: pick(item?.summaryZh) }
}

// ─────────────────────────────────────────────────────── 数字可溯（grounded）

const SCALE_WORDS = new Map([
  ['thousand', 3], ['million', 6], ['billion', 9], ['trillion', 12],
  ['千', 3], ['万', 4], ['萬', 4], ['亿', 8], ['億', 8], ['兆', 12],
])
const SCALE_LETTERS = new Map([['k', 3], ['m', 6], ['b', 9], ['t', 12]])
const NUM_TOKEN = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([ \t\-–—/]*)(billion|million|trillion|thousand|[kmbtKM]|[亿億万萬兆千])?/gi

function stripGrouping(s) {
  return s.replace(/(\d),(\d{3})(?=\D|$)/g, '$1$2')
}

function scaled(raw, pow) {
  const [intPart, fracPartRaw = ''] = String(raw).split('.')
  const fracPart = fracPartRaw.slice(0, pow)
  const digits = BigInt(intPart + fracPart)
  const exp = pow - fracPart.length
  return (digits * 10n ** BigInt(exp)).toString()
}

/** 抽出数值 token：{ raw, value, hasScale }。 */
export function numericTokens(text) {
  const out = []
  const s = String(text ?? '')
  const re = new RegExp(NUM_TOKEN.source, 'gi')
  let m
  while ((m = re.exec(s)) !== null) {
    const raw = stripGrouping(m[1])
    const word = m[3]
    let pow = 0
    if (word) {
      const lw = word.toLowerCase()
      if (SCALE_WORDS.has(lw)) pow = SCALE_WORDS.get(lw)
      else if (SCALE_LETTERS.has(lw) && word.length === 1) pow = SCALE_LETTERS.get(lw)
    }
    out.push({ raw, value: pow > 0 ? scaled(raw, pow) : raw, hasScale: pow > 0 })
  }
  return out
}

/**
 * 数字对账：模型输出里的每个数字都必须在原文（标题 + 摘要）里找到。
 * 精确等值：逐字符出现，或带量级的精确数值相等（22 亿 == $2.2B）。
 * 量级写错（177B 说成 177 亿）仍然被抓。多语种量级词（如印地语 लाख/करोड़）
 * 不在词表 → 保守判不合格、整条退回原文标题（不修补）。
 */
export function grounded(text, sourceText) {
  const src = String(sourceText ?? '')
  const srcNorm = stripGrouping(src)
  const srcValues = new Set(numericTokens(src).map((t) => t.value))
  const missing = []
  for (const t of numericTokens(text)) {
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
