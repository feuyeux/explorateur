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
// 网关：仓库根 `.env` 里的 LLM_FUYAO_*（由 @feuille/core llm 统一管理）；
// 数字对账由 @feuille/core grounding 提供。
import { normalizeQuotes } from './fetch.mjs'
import { degenerate, metaPerspective, usableMaterial } from './content.mjs'
import {
  loadDotEnv as loadEnv, gatewayConfig, chat, chatWithRetry, extractJsonArray,
} from '../../../packages/core/src/llm.ts'
import { numericTokens, grounded } from '../../../packages/core/src/grounding.ts'

export {
  degenerate, loadEnv, gatewayConfig, chat, chatWithRetry, extractJsonArray,
  numericTokens, grounded,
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
