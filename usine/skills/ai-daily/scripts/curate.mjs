// curate.mjs —— LLM 改写层（中文标题 + 一句话摘要 + 头条导语）
//
// **这一层只改措辞，不改事实**。抓回来的条目是英文标题 + 英文摘要，
// 而日报要中文——但「翻译」这件事一旦交给模型，最容易出的事是它顺手把
// 原文没有的数字、机构名、结论补进去。所以这里的规矩是：
//
//   **模型只允许做压缩与翻译；所有数字必须能在原文里找到。**
//   校验器 `grounded()` 会把模型输出里的每个数字与原文逐个对账，
//   对不上就**整条退回原文标题**（不修补、不改写、标注 fallback 原因）。
//
// 这样做的好处是：模型用得好，日报是中文的；模型飘了，日报退成英文原题，
// 事实仍然一条不差。**优雅降级，而不是静默降级。**
//
// 网关：`config/.env` 里的 LLM_FUYAO_*（OpenAI 兼容的 /chat/completions）。
// 凭据只读 env，不落盘、不进日志。
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { normalizeQuotes } from './fetch.mjs'
import { degenerate, metaPerspective, usableMaterial } from './content.mjs'

// degenerate 的定义搬到 content.mjs（与 metaPerspective 同族判定，放一起不漂）；
// 这里继续 re-export，老的 import 路径（../curate.mjs）不变。
export { degenerate }

const here = dirname(fileURLToPath(import.meta.url))
// skill 目录结构：<repo>/usine/skills/ai-daily/scripts/curate.mjs
// 往上 4 级是仓库根（config/.env 在那里）。
const REPO = resolve(here, '..', '..', '..', '..')

/** 从 config/.env 读凭据（机器本地，永不入库）。 */
export function loadEnv() {
  const p = join(REPO, 'config', '.env')
  if (!existsSync(p)) return {}
  const out = {}
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!m) continue
    out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

/**
 * 网关配置：环境变量优先于文件。
 *
 * **默认走 `fuyao-coding`（deepseek-v4.1-flash），不是 `fuyao-work`**：
 * 2026-12-01 实测同一批 12 条改写——
 *   fuyao-work   （glm-5.3-NVFP4）    165s，其中 reasoning 占 2841/3277 token
 *   fuyao-coding （deepseek-v4.1-flash）  4s
 * 差 40 倍。改写这活是「翻译 + 压缩」，不需要长推理链；work 那个模型把 87%
 * 的输出预算花在思维链上，整轮日报因此跑不完。
 * 用 work 时**必须**显式指定：`LLM_FUYAO_MODEL=fuyao-work`。
 */
export function gatewayConfig(env = loadEnv()) {
  const base = process.env.LLM_FUYAO_BASE_URL || env.LLM_FUYAO_BASE_URL
  const key = process.env.LLM_FUYAO_API_KEY || env.LLM_FUYAO_API_KEY
  const model = process.env.LLM_FUYAO_MODEL || env.LLM_FUYAO_MODEL || 'fuyao-coding'
  return { base, key, model, available: Boolean(base && key) }
}

/**
 * 网关缺失时**不报错**：改写层整体跳过，日报出英文原题版本。
 *
 * **超时是实测定的，不是拍的**：单批 12 条约 20s（2026-12-01 实测），
 * 但**并发会饿死**——4 批并发时 2 批直接超时 300s（其余两批 20s / 37s）。
 * 网关是本地 vLLM，并发上去后只有部分请求能拿到推理槽位，其余的排队等到超时。
 * 所以默认串行：批数 × 单批耗时是可预测的。
 */
export async function chat(cfg, messages, { maxTokens = 6800, temperature = 0.2, timeoutMs = 240_000, extraBody = null } = {}) {
  if (!cfg.available) throw new Error('gateway unavailable')
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const body = { model: cfg.model, messages, max_tokens: maxTokens, temperature }
    // extraBody：网关是 vLLM，`chat_template_kwargs.enable_thinking=false` 能关掉
    // 思维链。开着时模型会先写一大段推理再吐 JSON，批量改写的耗时翻好几倍。
    if (extraBody) Object.assign(body, extraBody)
    const res = await fetch(`${cfg.base.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      signal: ac.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`gateway HTTP ${res.status}`)
    const data = await res.json()
    const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('gateway returned empty content')
    }
    return content
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 带一次重试的 chat。
 *
 * **为什么要重试**：网关是本地 vLLM，实测会整批超时（2026-12-05 周报：8 批改写
 * 里 4 批直接失败，随后 7 次归纳调用全部抛错，整期周报只剩一条摘要）。
 * 这类失败是瞬时的，隔一两秒重发一次大多能过；不重试的代价是整期版面塌成留白，
 * 而门禁（当时）还把「全空」判成合法。
 *
 * **只重试一次**：连试两次不收敛就是真的坏了（纪律：同一修复连试 2 次就停），
 * 继续重试只会把跑批时间拖长。
 */
export async function chatWithRetry(cfg, messages, opts = {}, retries = 1) {
  let lastErr
  for (let i = 0; i <= retries; i++) {
    try {
      return await chat(cfg, messages, opts)
    } catch (e) {
      lastErr = e
      if (i < retries) await new Promise((r) => setTimeout(r, 1500))
    }
  }
  throw lastErr
}

/** 从可能带 markdown 围栏的输出里抠出 JSON 数组。 */
export function extractJsonArray(text) {
  if (typeof text !== 'string') return null
  let t = text.trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t)
  if (fence) t = fence[1].trim()
  const start = t.indexOf('[')
  const end = t.lastIndexOf(']')
  if (start < 0 || end <= start) return null
  try {
    const v = JSON.parse(t.slice(start, end + 1))
    return Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

/**
 * 量级词 → 10 的幂。
 *
 * **为什么要做量级换算**（2026-12-01 实测）：中文写「22 亿美元」，原文写
 * 「$2.2B」——**是同一个数**，但逐字符判账永远对不上，于是整条被退回原题。
 * 实测这一版 195 条里 8 条死于这一条（「1770 亿参数」vs「177-Billion」、
 * 「3000 万」vs「$30 million」…），代价是版面上出现一堆英文原题。
 *
 * **口径**：**精确等值**，不做近似、不做四舍五入。177B ≠ 177 亿（差 10 倍），
 * 那一类仍然必须被抓——量级写错就是事实错误。
 */
const SCALE_WORDS = new Map([
  ['thousand', 3], ['million', 6], ['billion', 9], ['trillion', 12],
  ['千', 3], ['万', 4], ['萬', 4], ['亿', 8], ['億', 8], ['兆', 12],
])
/** 单字母量级：k/m/b/t（$2.2B / 30M）。 */
const SCALE_LETTERS = new Map([['k', 3], ['m', 6], ['b', 9], ['t', 12]])
/** 英文月份名（用于「12 月」↔「December」这类翻译等价）。 */
const MONTH_WORDS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
]
const MONTH_CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']

/**
 * 数值 token 正则：数字（可带千分位 / 小数）+ 可选量级词。
 *
 * 分隔符允许空格 / 连字符 / 斜杠：`177-Billion-Parameter` 要能读成
 * 「177 × 10^9」，`$2.2B` 要能读成「2.2 × 10^9」。
 */
const NUM_TOKEN = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([ \t\-–—/]*)(billion|million|trillion|thousand|[kmbtKM]|[亿億万萬兆千])?/gi

/** 千分位逗号去掉（1,770 → 1770）。 */
function stripGrouping(s) {
  return s.replace(/(\d),(\d{3})(?=\D|$)/g, '$1$2')
}

/**
 * 把「数字 + 量级」算成精确的十进制值（字符串，避免浮点误差）。
 *
 * `scaled('2.2', 9)` → '2200000000'；`scaled('177', 9)` → '177000000000'。
 * 小数靠右移位数消化（2.2 → 22 × 10^(9-1)）。
 *
 * ⚠️ 小数位数不能超过量级本身的精度：`scaled('1.23456', 3)`（千）若直接按
 * `pow - fracPart.length` 算，exp 会是负数，`10n ** -2n` 直接抛
 * `RangeError: Exponent must be non-negative`——这不是假设，是模型输出里
 * 任何「千/万/k」前出现 4 位以上小数就会炸穿 grounded()，进而把
 * curate() 的整批改写捕获成 catch 分支（该批次剩余条目的改写结果丢失但
 * 不报具体原因）。小数位数本来就超出了这个量级该有的精度，截断到 pow
 * 位是合理的退化，不是编造数字。
 */
function scaled(raw, pow) {
  const [intPart, fracPartRaw = ''] = String(raw).split('.')
  const fracPart = fracPartRaw.slice(0, pow)
  const digits = BigInt(intPart + fracPart)
  const exp = pow - fracPart.length
  return (digits * 10n ** BigInt(exp)).toString()
}
/**
 * 从文本里抽出数值 token：{ raw（去分位的数字串）, value（带量级的精确值；无量级时等于 raw）, hasScale }。
 *
 * @param {string} text
 * @returns {Array<{raw: string, value: string, hasScale: boolean, index: number}>}
 *   `index` 是该数字在 text 里的起始字符位置——grounded() 用它来精确豁免
 *   「紧跟着月字的那一次出现」，而不是按数值豁免同文本里所有同值数字。
 */
export function numericTokens(text) {
  const out = []
  const s = String(text ?? '')
  NUM_TOKEN.lastIndex = 0
  let m
  while ((m = NUM_TOKEN.exec(s)) !== null) {
    const raw = stripGrouping(m[1])
    const word = m[3]
    let pow = 0
    if (word) {
      const lw = word.toLowerCase()
      if (SCALE_WORDS.has(lw)) pow = SCALE_WORDS.get(lw)
      else if (SCALE_LETTERS.has(lw) && word.length === 1) pow = SCALE_LETTERS.get(lw)
    }
    out.push({ raw, value: pow > 0 ? scaled(raw, pow) : raw, hasScale: pow > 0, index: m.index })
  }
  return out
}

/** 原文里是否提到某个月份（英文名或中文名）。 */
function sourceHasMonth(src, n) {
  const lower = src.toLowerCase()
  if (lower.includes(MONTH_WORDS[n - 1])) return true
  return src.includes(`${MONTH_CN[n - 1]}月`)
}

/**
 * 数字对账：模型输出里的每个数字串都必须能在原文里找到。
 *
 * 判定口径（**精确等值，不做近似**）：
 *
 * 1. **逐字符**：数字串（去掉千分位逗号）在原文里出现 → 放行。
 * 2. **量级等价**：中文「22 亿」与英文「$2.2B」是同一个数 → 放行。
 *    量级写错（177B 说成 177 亿）**仍然被抓**。
 * 3. **月份等价**：原文的 December ↔ 中文「12 月」→ 放行。
 *    只认紧跟「月」字的数字，「12 个」不适用。
 *
 * 不做「3→三」的中文数字互转：中文数字本来就无法机械对账，放它进来只会制造噪声。
 *
 * ⚠️ 「只认紧跟月字的数字」这条必须按**出现位置**豁免，不能按数值豁免——
 * 2026-12-01 之后发现的真实漏洞：「将于12月在12个国家同步发布」里，第一个
 * 12 紧跟「月」是真月份；第二个 12（个国家）是编造的，但旧写法按
 * `allowedMonths.has(Number(t.raw))` 只看数值，两个 12 数值相同、原文又真有
 * December，于是把编造的「12 个国家」也一起放行了。改成记录「月」字出现的
 * 具体字符位置（monthOccurrenceIndex），只豁免那一次 token，不豁免同文本
 * 里数值恰好相同的其他 token。
 */
export function grounded(text, sourceText) {
  const src = String(sourceText ?? '')
  const srcNorm = stripGrouping(src)
  const srcValues = new Set(numericTokens(src).map((t) => t.value))
  const s = String(text ?? '')
  const monthOccurrenceIndex = new Set()
  const monthRe = /(\d{1,2})\s*月/g
  let mm
  while ((mm = monthRe.exec(s)) !== null) {
    const n = Number(mm[1])
    if (n >= 1 && n <= 12 && sourceHasMonth(src, n)) monthOccurrenceIndex.add(mm.index)
  }
  const missing = []
  for (const t of numericTokens(s)) {
    if (monthOccurrenceIndex.has(t.index)) continue
    // **带量级的 token 只按值判**：原文「177-Billion」里有「177」，
    // 但模型说「177 亿」是差 10 倍的事实错误——裸数字逐字符命中**不能**放行它。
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

/**
 * 批量改写。输入 clusters，输出带 zhTitle/summary/lead 的新数组。
 *
 * **不改写任何字段**（id/url/publishedAt/section/also 原样保留）——
 * 模型只填 zhTitle、summary，头条那条多填一个 lead。
 *
 * @param {Array} clusters 全量条目
 * @param {{cfg?: object, now?: number, targets?: Array, leadId?: string}} opts
 *   `targets` 决定哪些条目值得花 token 改写（由调用方按「每个栏目都覆盖」
 *   的配额挑好，**不要在这里按数组顺序截断**——数组顺序是抓取顺序，
 *   不是重要性顺序，截前 60 条等于随机丢掉一半要改写的条目）。
 *   `leadId` 指定哪一条要写头条导语（**必须是打分最高的那条**，
 *   否则导语会挂在一条边角条目上）。
 */
export async function curate(clusters, opts = {}) {
  const cfg = opts.cfg ?? gatewayConfig()
  const out = clusters.map((c) => ({ ...c, zhTitle: null, summaryZh: null, lead: null, fallback: null }))
  const indexOf = new Map(clusters.map((c, i) => [c.id, i]))

  if (!cfg.available) {
    for (const c of out) c.fallback = 'gateway-unavailable'
    return { items: out, usedGateway: false, reason: 'gateway-unavailable' }
  }

  // 没指定 targets 就全量改写（调用方负责给配额）。
  const target = opts.targets ?? clusters
  const batchSize = 12
  // **串行**（concurrency 默认 1）：实测 4 批并发时 2 批直接超时 300s，
  // 而单批只要 20s——网关是本地 vLLM，并发上去只有部分请求拿得到推理槽位，
  // 其余排队等到超时。串行的总耗时（批数 × 20s）反而更短也更可预测。
  const concurrency = opts.concurrency ?? 1
  const batches = []
  for (let i = 0; i < target.length; i += batchSize) batches.push(target.slice(i, i + batchSize))

  let usedGateway = false
  let reason = null
  let done = 0
  let batchesOk = 0

  const runBatch = async (batch) => {
    const numbered = batch.map((c, j) => {
      // **素材先过一道闸再进 prompt**：信源自带的容器句（「内容为 XXX 相关分享」）
      // 一旦喂给模型，模型就会照抄那个框架——实测产出「内容围绕单个 Claude Code
      // 会话扩展为智能体团队」这种零信息摘要。容器句不是正文，直接当空素材处理。
      const mat = usableMaterial(c.summary)
      return {
        n: j + 1,
        lang: c.lang === 'zh' ? 'zh' : 'en',
        title: c.title,
        // 素材不合格 → detail 传空串，模型只凭标题改写（够用：标题本身含核心事实）
        detail: mat.ok ? String(c.summary ?? '').slice(0, 400) : '',
        source: c.sourceName,
      }
    })
    const prompt = [
      '你是一名中文科技媒体编辑。把下面每条新闻素材改写成日报条目。',
      '严格规则：',
      '1. lang=en 的做**翻译与压缩**；lang=zh 的原文已是中文，只做**压缩**（不要改写成别的说法）。',
      '2. 只做翻译与压缩，不得补充素材没有的事实、数字、机构名或结论。',
      '3. 输出里的任何数字必须在 title 或 detail 中原样出现。',
      '4. zhTitle ≤ 26 个汉字，概括要点，不要加书名号。',
      '5. summary 一句话，≤ 60 个汉字，补充标题没说的信息。',
      '6. 只输出 JSON 数组，不要任何解释文字。',
      '—— 摘要口径（这条最容易写歪，务必遵守）——',
      '7. summary 写的是**这条新闻讲了什么**（发生了什么、发布了什么、结论是什么），',
      '   **不是**「这篇文章/这个内容/这个分享讲了什么」。',
      '   禁止出现「内容为…」「内容围绕…」「报道聚焦…」「介绍了…的相关分享」这类**以信源自身为视角**的句子。',
      '   反例：「内容围绕单个 Claude Code 会话扩展为智能体团队。」',
      '   正例：「开发者演示了如何把一次 Claude Code 会话扩展成多智能体协作。」',
      '8. detail 为空时（该信源不提供正文），**只根据 title 概括**；',
      '   若 title 本身信息极少，summary 就写最朴素的事实陈述，不要编造细节，也不要写空话。',
      '9. 不要把信源名、栏目名、「本文」「该文」写进 summary。',
      '输入：',
      JSON.stringify(numbered),
      '输出格式：',
      JSON.stringify([{ n: 1, zhTitle: '中文标题', summary: '一句话摘要' }]),
    ].join('\n')

    try {
      const raw = await chatWithRetry(cfg, [
        { role: 'system', content: '你只输出 JSON 数组。' },
        { role: 'user', content: prompt },
      ], { maxTokens: 6800, temperature: 0.2, timeoutMs: 240_000 })
      usedGateway = true
      batchesOk += 1
      const arr = extractJsonArray(raw)
      if (!arr) { reason = 'json-parse-failed'; return }
      const byN = new Map(arr.map((x) => [Number(x.n), x]))
      for (const [j, c] of batch.entries()) {
        const idx = indexOf.get(c.id)
        if (idx === undefined) continue
        const got = byN.get(j + 1)
        if (!got || !got.zhTitle) { out[idx].fallback = 'missing-item'; continue }
        const srcText = `${c.title} ${c.summary ?? ''}`
        const g1 = grounded(got.zhTitle, srcText)
        const g2 = grounded(got.summary ?? '', srcText)
        if (!g1.ok || !g2.ok) {
          out[idx].fallback = `ungrounded:${[...g1.missing, ...g2.missing].join(',')}`
          continue
        }
        // **信源视角判定**：模型写的摘要若还是「内容围绕…」「报道聚焦…」这类容器句，
        // 整条退回原题。**不修补、不改写**——修补 = 造事实。
        //
        // **为什么不靠 prompt 就够了**：prompt 里已经明令禁止，但模型仍会偶发犯
        // （尤其 detail 为空、只能从标题外推的时候）。这里是一道**独立于模型**的
        // 机器闸：命中即退回，版面上不会出现「内容围绕 X」这种零信息摘要。
        const mpSummary = metaPerspective(got.summary ?? '')
        const mpTitle = metaPerspective(got.zhTitle)
        if (mpSummary.hit || mpTitle.hit) {
          out[idx].fallback = `meta-perspective:${mpSummary.hit ? mpSummary.id : mpTitle.id}`
          continue
        }
        // 模型输出也要过一遍引号归一：模型爱写中文弯引号，而弯引号在中文衬线
        // 字体里是全角字形，英文专名里会出现「Anthropic’ s」这种凭空多一格的排版。
        out[idx].zhTitle = normalizeQuotes(String(got.zhTitle)).slice(0, 60)
        const sum = normalizeQuotes(String(got.summary ?? '')).trim()
        if (degenerate(sum)) {
          // 摘要是退化产物（多半是素材为空时硬编的符号）——丢掉摘要，保留标题。
          out[idx].summaryZh = null
          out[idx].fallback = 'empty-summary'
          continue
        }
        out[idx].summaryZh = sum.slice(0, 240)
      }
    } catch (e) {
      reason = String(e.message ?? e)
    }
  }

  // 并发池：固定 worker 数轮转消费批次，不一次全开。
  let cursor = 0
  const worker = async () => {
    while (cursor < batches.length) {
      const b = batches[cursor++]
      await runBatch(b)
      done += 1
      if (opts.onProgress) opts.onProgress(done, batches.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, worker))

  // 头条导语：单独一次调用，只描述**这一条**，且必须落在原文事实上。
  const leadIdx = opts.leadId ? indexOf.get(opts.leadId) : undefined
  const head = leadIdx !== undefined ? out[leadIdx] : out.find((c) => c.lead === null && c.zhTitle)
  if (head) {
    const srcText = `${head.title} ${head.summary ?? ''}`
    // 导语的素材同样先过闸：容器句进 prompt，模型就会把容器框架带进导语。
    const leadMat = usableMaterial(head.summary)
    try {
      const raw = await chatWithRetry(cfg, [
        { role: 'system', content: '你只输出纯文本导语，不要标题、不要 JSON。' },
        {
          role: 'user',
          content: [
            '根据下面这条新闻写一段 2-3 句的中文导语，供日报头版使用。',
            '规则：不得出现原文没有的数字、机构名或结论；只描述原文已有信息。',
            '导语要讲**这条新闻讲了什么**，禁止「本文介绍…」「该报道聚焦…」「内容围绕…」这类以文章自身为视角的句子。',
            '新闻标题：' + head.title,
            '原文摘要：' + (leadMat.ok ? String(head.summary ?? '').slice(0, 600) : '（该信源不提供正文）'),
          ].join('\n'),
        },
      ], { maxTokens: 6800, temperature: 0.3, timeoutMs: 240_000 })
      const text = normalizeQuotes(String(raw).trim().split('\n').map((l) => l.trim()).filter(Boolean)[0] ?? '')
      const g = grounded(text, srcText)
      // 导语同样过信源视角闸：命中就丢掉导语（头版退回用标题/摘要），
      // 不拿一个「本文介绍了…」的导语占头版最显眼的位置。
      const mp = metaPerspective(text)
      if (!g.ok) head.leadFallback = `ungrounded:${g.missing.join(',')}`
      else if (mp.hit) head.leadFallback = `meta-perspective:${mp.id}`
      else if (text) head.lead = text.slice(0, 220)
    } catch (e) {
      head.leadFallback = String(e.message ?? e)
    }
  }

  // 改写成功与否**按批次数**，不按「有没有报错」：
  // 网关超时会让某几批失败，但其余批成功——此时日报是「部分中文、部分原题」，
  // 说成「网关不可用」是误报（2026-12-01 实测踩过：4 批全超时，
  // 日志却印成「网关不可用」，真因是超时不是缺凭据）。
  const okBatches = batchesOk
  const failedBatches = batches.length - okBatches
  return {
    items: out,
    usedGateway: okBatches > 0,
    reason: reason ?? null,
    okBatches,
    failedBatches,
    totalBatches: batches.length,
  }
}
