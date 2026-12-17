// weekly.mjs —— 周报内容层：从一周条目里选出值得成稿的，再让模型归纳成
// 「主线 / 头条 / 要闻 / 脉络 / 数字」，每一块都过机器对账。
//
// **为什么周报要另有一层**：日报的读法是「今天发生了什么」，所以日报是条目流；
// 周报的读法是「这一周到底发生了什么、意味着什么」，一份 245 条的清单加一张
// 各版条目数的柱状图，回答不了这个问题——条目数不是信息，归纳才是。
// 2026-12-05 的首版周报就是 245 条一句话加一张柱状图，用户的原话是
// 「带不来任何的实际信息」，这一层是为那句话写的。
//
// **这一层仍然不许编**：
//   · 每一块（主线 / 头条 / 要闻 / 脉络 / 数字）都必须引用具体条目；
//   · 块里出现的每个数字，都必须在该块所引条目的标题或摘要里原样出现
//     （复用 curate.mjs 的 grounded()，量级等价、月份等价的口径不变）；
//   · 信源视角的句子（「本文」「该报道」「内容围绕」）一律丢弃；
//   · 只是把某条摘要复述一遍的块（echo）也丢弃——那是列表换了件衣服；
//   · 对账不过就**丢这一块**，不修补、不改写；丢到一块不剩时退回条目本身。
import { SECTIONS, sectionById } from './sources.mjs'
import { chatWithRetry, grounded } from './curate.mjs'
import { metaPerspective } from './content.mjs'
import { normalizeQuotes } from './fetch.mjs'

/** 周报的时效衰减：半衰期 72 小时（日报是 12 小时）。一周的尺度上，三天前的头条不该被判成旧闻。 */
const WEEK_HALF_LIFE_H = 72

/** 周报打分的先验：覆盖家数 × 信源权重 × 周尺度新鲜度。 */
export function weeklyScore(item, now) {
  const coverage = 1 + (item.also?.length ?? 0)
  const weight = item.weight ?? 0.5
  const ageH = item.publishedAt ? Math.max(0, (now - Date.parse(item.publishedAt)) / 3600_000) : WEEK_HALF_LIFE_H
  return coverage * weight / (1 + ageH / WEEK_HALF_LIFE_H)
}

/**
 * 选稿：每版取前 N 条（按周报打分），**再保证头条在选稿里**。
 *
 * 选稿不是「截断」：周报的版面只容得下几十条成稿，剩下的留在台账里，
 * 页面上要如实写「收录 M 条、成稿 N 条」。
 */
export function pickWeekly(clusters, { now, perSection = 14, leadId = null } = {}) {
  const sorted = [...clusters].sort((a, b) => weeklyScore(b, now) - weeklyScore(a, now))
  const bySection = new Map(SECTIONS.map((s) => [s.id, []]))
  for (const it of sorted) {
    const sec = bySection.has(it.section) ? it.section : 'tool'
    if (bySection.get(sec).length < perSection) bySection.get(sec).push(it)
  }
  if (leadId) {
    const lead = sorted.find((c) => c.id === leadId)
    const sec = lead?.section && bySection.has(lead.section) ? lead.section : 'tool'
    const list = bySection.get(sec) ?? []
    if (lead && !list.some((c) => c.id === lead.id)) {
      // 头条可能不在该版前 N 条里（打分只认覆盖与时效）。**补进去，不挤掉别人**：
      // 头版要引用的那条，详情页里必须找得到。
      list.unshift(lead)
      bySection.set(sec, list)
    }
  }
  const chosen = new Set([...bySection.values()].flat().map((c) => c.id))
  return { bySection, chosen, sorted }
}

// ────────────────────────────────────────────── 对账工具

/** 本条目的素材文本（数字对账的原文）。 */
export function materialsOf(item) {
  return `${item.title} ${item.summary ?? ''}`.trim()
}

/** 一批条目的素材合集。 */
export function materialsFor(items) {
  return items.map(materialsOf).join('\n')
}

/** 去掉标点与空白的归一化文本（echo 判定用）。 */
function flat(text) {
  return String(text ?? '').replace(/[\s，。；：、！？,.;:!?"'“”‘’（）()《》【】\-—…]/g, '')
}

/** 两个文本的相似度（字符二元组 Jaccard），只用于 echo 判定。 */
function similar(a, b) {
  const A = flat(a), B = flat(b)
  if (!A || !B) return 0
  const grams = (s) => {
    const set = new Set()
    for (let i = 0; i + 2 <= s.length; i++) set.add(s.slice(i, i + 2))
    return set
  }
  const ga = grams(A), gb = grams(B)
  if (!ga.size || !gb.size) return 0
  let inter = 0
  for (const g of ga) if (gb.has(g)) inter += 1
  return inter / (ga.size + gb.size - inter)
}

/** 数字是不是「社区热度」（下载量 / 点赞 / 评分 / 评论）。 */
// 「下载」单独出现不算热度（论文数据集下载、软件下载都是正文）；
// 命中这组模式的才是「被点了多少下」：下载量 / 1734 次下载 / 点赞 / 评论数 / star。
const HEAT = /下载量|下载次数|下载数|\d+\s*次下载|点赞|点踩|评论数|\d+\s*条评论|stars?\b/i

function hasHeat(text) {
  return HEAT.test(String(text ?? ''))
}

/**
 * 数字卡片的显示值：必须含数字、不能太长。
 *
 * **不在这里限定单位**（早先的版本只认一份单位白名单，结果「100 万 token」
 * 这类正常写法被判成坏值，5 张卡丢了 4 张）。值到底有没有出处由 grounded()
 * 判——这里只管「它是不是一个可展示的数字」。
 */
function numericValueOk(value) {
  const v = String(value ?? '').trim()
  return /\d/.test(v) && v.length <= 18
}

// ────────────────────────────────────────────── JSON 抽取

/** 从可能带围栏/前后缀的输出里抠出 JSON 对象。 */
export function extractJsonObject(text) {
  if (typeof text !== 'string') return null
  let t = text.trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t)
  if (fence) t = fence[1].trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const v = JSON.parse(t.slice(start, end + 1))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

// ────────────────────────────────────────────── 校验：每一块都要能站住

/**
 * 校验一段生成文本。返回 { ok, reason }。
 * @param {string} text
 * @param {Array} items 这一段引用的条目
 * @param {{min?:number,max?:number,echoOf?:Array}} opts
 */
function checkText(text, items, { min = 0, max = 400, echo = true } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return { ok: false, reason: 'empty' }
  if (t.length < min) return { ok: false, reason: `too-short:${t.length}` }
  if (t.length > max) return { ok: false, reason: `too-long:${t.length}` }
  const mp = metaPerspective(t)
  if (mp.hit) return { ok: false, reason: `meta-perspective:${mp.id}` }
  // **社区热度不是周报的信息**：下载量 / 点赞 / 评论只说明「这条被点了多少下」，
  // 说明不了「这周发生了什么」。实测 2026-12-05 首版：头条第二段写成了
  // 「无审查版及 GGUF 版本在社区出现，下载量分别达 1734 和 63594」——
  // 头版最显眼的位置，读者拿到的是一串热度数字。命中即丢这一块。
  if (hasHeat(t)) return { ok: false, reason: 'heat' }
  const g = grounded(t, materialsFor(items))
  if (!g.ok) return { ok: false, reason: `ungrounded:${g.missing.join(',')}` }
  // echo：整段只是某条摘要的复述 → 等于把列表换成了散文。
  // **数字卡片不适用**：卡片正文本来就是把原文那个数字说一遍（「100 万 token」），
  // 判 echo 会把正常的卡片丢掉（2026-12-05 实测：5 张卡被误杀成 3 张）。
  if (echo) {
    for (const it of items) {
      if (similar(t, it.summaryZh ?? it.summary ?? '') > 0.82) return { ok: false, reason: 'echo' }
    }
  }
  return { ok: true }
}

/** 校验引用数组：必须是非空整数、落在候选里、去重。 */
function checkItemsIds(list, maxN) {
  if (!Array.isArray(list) || !list.length) return null
  const ids = []
  for (const x of list) {
    const n = Number(x)
    if (!Number.isInteger(n) || n < 1 || n > maxN) return null
    if (!ids.includes(n)) ids.push(n)
  }
  return ids
}

// ────────────────────────────────────────────── 栏目主线

/**
 * 一个栏目的主线。**一次调用**：栏目的条目本来就是一回事，拆批会让主线断成两段。
 * @returns {Promise<{threads:Array, rest:Array, reason:string|null}>}
 */
async function sectionThreads({ cfg, section, items, log }) {
  const numbered = items.map((it, i) => ({
    n: i + 1,
    t: it.zhTitle ?? it.title,
    s: it.summaryZh ?? it.summary ?? '',
    src: it.sourceName,
  }))
  const prompt = [
    `你是中文科技周刊的栏目编辑，负责「${section.name}」版（${section.desc}）。`,
    '下面是这一周该版的候选条目：编号、标题、摘要、来源。',
    '把它们组织成 2-3 条「本周主线」。每条主线写一段 100-140 字的综述。',
    '要求：',
    '1. 先判断这一版真正的主线是什么：同一件事的多家报道、同一方向上多家公司的动作、同一条技术路线的推进。**凑不成线的条目留在 rest，不要硬塞。**',
    '2. 每条主线用一个判断句开头，再用事实与数字支撑。**不要逐条罗列**「A 做了……；B 做了……」，同一方向的动作要归并或对比。',
    '3. 只写条目里已有的事实。**任何数字都必须原样出现在条目里**，不得换算、不得新造。',
    '4. 标题要具体到主体或数字，不要「能力持续提升」「生态加速完善」这类能套在任何一周的标题。',
    '5. 不许空话，不许写「本文」「该报道」「内容围绕」「据报道」。',
    '6. **不要自己数数**：不要写「七家公司联署」「四项发布」这类你数出来的汇总数量——除非原文明确写了这个数字。数错一个就是事实错误，而机器对账只认阿拉伯数字，中文数字它抓不到。',
    '7. 只输出 JSON：{"threads":[{"title":"不超过 14 字","text":"...","items":[3,7]}],"rest":[9,10]}',
    '输入：',
    JSON.stringify(numbered),
  ].join('\n')

  try {
    const raw = await chatWithRetry(cfg, [
      { role: 'system', content: '你只输出 JSON 对象。' },
      { role: 'user', content: prompt },
    ], { maxTokens: 6000, temperature: 0.3, extraBody: { chat_template_kwargs: { enable_thinking: false } } })
    const obj = extractJsonObject(raw)
    if (!obj) return { threads: [], rest: [], reason: 'json-parse-failed' }
    const threads = []
    const dropped = []
    for (const th of obj.threads ?? []) {
      const ids = checkItemsIds(th.items, items.length)
      if (!ids) { dropped.push('thread:bad-citation'); continue }
      const picked = ids.map((n) => items[n - 1])
      const title = String(th.title ?? '').trim()
      if (!title || title.length > 24) { dropped.push('thread:bad-title'); continue }
      const chk = checkText(th.text, picked, { min: 70, max: 260 })
      if (!chk.ok) { dropped.push(`thread:${chk.reason}`); continue }
      threads.push({
        title: normalizeQuotes(title),
        text: normalizeQuotes(String(th.text).trim()),
        items: picked.map((it) => it.id),
      })
    }
    log?.(`[周报] ${section.name}：${threads.length} 条主线${dropped.length ? `，丢弃 ${dropped.join(' / ')}` : ''}`)
    return { threads, rest: (obj.rest ?? []).map(Number).filter((n) => n >= 1 && n <= items.length), reason: null }
  } catch (e) {
    const reason = String(e?.message ?? e)
    log?.(`[周报] ${section.name}：归纳失败（${reason}）`)
    return { threads: [], rest: [], reason }
  }
}

// ────────────────────────────────────────────── 头版

/**
 * 头版四件套：头条 3 段、要闻 6 条、脉络 2 条、数字 5 个。
 *
 * 头版**必须**围绕指定的头条条目写（`leadId`）——主编的口径是「这周最大的
 * 一件事」，不是「打分最高的一条」。
 */
async function frontPage({ cfg, items, sections, leadItem, log }) {
  const numbered = items.map((it, i) => ({
    n: i + 1,
    t: it.zhTitle ?? it.title,
    s: it.summaryZh ?? it.summary ?? '',
    src: it.sourceName,
    sec: it.sectionName,
  }))
  const leadN = items.findIndex((it) => it.id === leadItem.id) + 1
  const outline = [...sections.entries()].map(([secId, list]) => ({
    sec: sectionById(secId)?.name ?? secId,
    threads: list.threads.map((t) => t.title),
  }))
  const prompt = [
    '你是中文科技周刊主编，正在编这一期的头版。头版要回答「这周到底发生了什么、意味着什么」。',
    `本期的头条条目已经定了：编号 ${leadN}（${leadItem.zhTitle ?? leadItem.title}）。lead 必须围绕它写。`,
    '材料一：各版主线（栏目 + 标题）。材料二：候选条目（编号、标题、摘要、来源、日期、栏目）。',
    '写四样东西，全部中文：',
    '1) lead：3 段，每段 80-110 字。第一段讲事件本身（谁、什么、规格、关键数字）；第二段只写**与头条同一条线索**的进展——同一模型家族、同一技术路线或直接竞品，**不要把这一周的其他新闻拼进来**；第三段讲影响与下一步（只能引用条目里已有的判断或事实，不要复述第一段的规格与数字）。items 必须包含头条编号，只能再引与头条同一条线索的 1-3 条条目。',
    '2) briefs：6 条本周要闻（不得与头条同一条），每条 {"headline": 不超过 16 字, "text": 70-100 字, "items":[编号]}。',
    '3) trends：2 条本周脉络，每条 90-130 字，必须跨 2 个以上栏目，指出这一周的共同方向；要有具体主体与数字。',
    '4) numbers：5 个本周数字 {"label": 不超过 10 字, "value": 原样数字, "text": 不超过 28 字, "items":[编号]}。选**本周发生的事**里的数字（发布规格、投资额、收入、价格、参数），不要选论文摘要里的背景统计（「到 2030 年缺 1100 万医护」这类），**不要下载量、点赞、评论、star 这类社区热度**。',
    '硬规则：任何数字必须原样出现在**你所引用的那几条**条目里，引用其他条目的数字不算数；不要写具体日期（「12 月 4 日」这类），用「本周」「这周」指代；**不要自己数数**（「七家公司联署」这类汇总数量，除非原文明确写了），**不要写下载量、点赞、评论、star 这类社区热度**；不要写「影响与下一步：」这类结构提示语；不许空话；不许写「本文」「该报道」「内容围绕」。',
    '只输出 JSON：',
    '{"lead":{"paragraphs":["","",""],"items":[]},"briefs":[{"headline":"","text":"","items":[]}],"trends":[{"title":"","text":"","items":[]}],"numbers":[{"label":"","value":"","text":"","items":[]}]}',
    '材料一：' + JSON.stringify(outline),
    '材料二：' + JSON.stringify(numbered),
  ].join('\n')

  const out = { lead: null, briefs: [], trends: [], numbers: [], dropped: [] }
  try {
    const raw = await chatWithRetry(cfg, [
      { role: 'system', content: '你只输出 JSON 对象，不要解释。' },
      { role: 'user', content: prompt },
    ], { maxTokens: 7000, temperature: 0.3, extraBody: { chat_template_kwargs: { enable_thinking: false } } })
    const obj = extractJsonObject(raw)
    if (!obj) return { ...out, reason: 'json-parse-failed' }

    // ── 头条 ──
    const leadIds = checkItemsIds(obj.lead?.items, items.length)
    const paras = Array.isArray(obj.lead?.paragraphs)
      ? obj.lead.paragraphs.map((p) => String(p ?? '').trim()).filter(Boolean).slice(0, 3)
      : []
    if (leadIds && leadIds.includes(leadN) && paras.length >= 2) {
      const picked = leadIds.map((n) => items[n - 1])
      const chk = checkText(paras.join('\n'), picked, { min: 180, max: 520 })
      if (chk.ok) out.lead = { paragraphs: paras.map((p) => normalizeQuotes(p)), items: picked.map((it) => it.id) }
      else {
        out.dropped.push(`lead:${chk.reason}`)
        if (process.env.AI_DAILY_DEBUG) console.log('[周报:debug] lead →', paras.join(' / ').slice(0, 300))
      }
    } else {
      out.dropped.push('lead:bad-shape')
    }

    // ── 要闻 ──
    for (const b of obj.briefs ?? []) {
      const ids = checkItemsIds(b.items, items.length)
      if (!ids) { out.dropped.push('brief:bad-citation'); continue }
      const picked = ids.map((n) => items[n - 1])
      if (picked.some((it) => it.id === leadItem.id)) { out.dropped.push('brief:duplicate-lead'); continue }
      const headline = String(b.headline ?? '').trim()
      if (!headline || headline.length > 22) { out.dropped.push('brief:bad-headline'); continue }
      const chk = checkText(b.text, picked, { min: 40, max: 160 })
      if (!chk.ok) {
        out.dropped.push(`brief:${chk.reason}`)
        if (process.env.AI_DAILY_DEBUG) console.log('[周报:debug] brief →', String(b.text ?? '').slice(0, 200))
        continue
      }
      if (out.briefs.some((x) => x.headline === headline)) continue
      out.briefs.push({ headline: normalizeQuotes(headline), text: normalizeQuotes(String(b.text).trim()), items: picked.map((it) => it.id) })
    }
    out.briefs = out.briefs.slice(0, 8)

    // ── 脉络 ──
    for (const t of obj.trends ?? []) {
      const ids = checkItemsIds(t.items, items.length)
      if (!ids || ids.length < 2) { out.dropped.push('trend:bad-citation'); continue }
      const picked = ids.map((n) => items[n - 1])
      const secs = new Set(picked.map((it) => it.section))
      if (secs.size < 2) { out.dropped.push('trend:single-section'); continue }
      const chk = checkText(t.text, picked, { min: 60, max: 220 })
      if (!chk.ok) {
        out.dropped.push(`trend:${chk.reason}`)
        if (process.env.AI_DAILY_DEBUG) console.log('[周报:debug] trend →', String(t.text ?? '').slice(0, 220))
        continue
      }
      const title = String(t.title ?? '').trim()
      if (!title || title.length > 24) { out.dropped.push('trend:bad-title'); continue }
      out.trends.push({ title: normalizeQuotes(title), text: normalizeQuotes(String(t.text).trim()), items: picked.map((it) => it.id) })
    }
    out.trends = out.trends.slice(0, 3)

    // ── 数字 ──
    for (const x of obj.numbers ?? []) {
      const ids = checkItemsIds(x.items, items.length)
      if (!ids) { out.dropped.push('number:bad-citation'); continue }
      const [it] = ids.map((n) => items[n - 1])
      const value = String(x.value ?? '').trim()
      const label = String(x.label ?? '').trim()
      const text = String(x.text ?? '').trim()
      if (!label || label.length > 12) { out.dropped.push('number:bad-label'); continue }
      if (!value || !numericValueOk(value)) { out.dropped.push('number:bad-value'); continue }
      if (!text || text.length > 44) { out.dropped.push('number:bad-text'); continue }
      if (hasHeat(`${label} ${text}`)) { out.dropped.push('number:heat'); continue }
      // 论文版里的数字多半是「背景统计」（预测、缺口、比例），不是本周发生的事。
      // 编辑口径：数字卡片只讲本周的动作，讲背景的留给论文版正文。
      if (it.section === 'paper') { out.dropped.push('number:paper-stat'); continue }
      // 数字必须真的在所引条目里（value 与说明里的数字都要对得上）
      const chk = checkText(`${value} ${text}`, [it], { min: 4, max: 80, echo: false })
      if (!chk.ok) {
        out.dropped.push(`number:${chk.reason}`)
        if (process.env.AI_DAILY_DEBUG) console.log('[周报:debug] number →', value, '|', text)
        continue
      }
      out.numbers.push({ label: normalizeQuotes(label), value: normalizeQuotes(value), text: normalizeQuotes(text), items: [it.id] })
    }
    out.numbers = out.numbers.slice(0, 6)
    log?.(`[周报] 头版：头条 ${out.lead ? '成' : '退'}，要闻 ${out.briefs.length} 条，脉络 ${out.trends.length} 条，数字 ${out.numbers.length} 个${out.dropped.length ? `；丢弃 ${out.dropped.join(' / ')}` : ''}`)
  } catch (e) {
    out.reason = String(e?.message ?? e)
  }
  return out
}

// ────────────────────────────────────────────── 总装

/**
 * 生成周报内容。
 *
 * @param {object} opts
 * @param {Map<string, Array>} opts.bySection 每版选中的条目（已改写，含 zhTitle/summaryZh）
 * @param {Array} opts.items 全部选中条目（平铺，头版候选）
 * @param {object} opts.leadItem 头条条目
 * @param {object} opts.cfg 网关配置
 * @returns {Promise<{weekly:object, stats:object}>}
 */
export async function synthesizeWeekly({ bySection, items, leadItem, cfg, log }) {
  const sections = new Map()
  let threadsOk = 0
  const sectionDrops = []
  for (const sec of SECTIONS) {
    const list = bySection.get(sec.id) ?? []
    if (!list.length) { sections.set(sec.id, { threads: [], reason: 'empty' }); continue }
    const r = await sectionThreads({ cfg, section: sec, items: list, log })
    if (r.threads.length) threadsOk += r.threads.length
    else sectionDrops.push(`${sec.name}:${r.reason ?? 'no-thread'}`)
    sections.set(sec.id, { threads: r.threads, rest: r.rest, reason: r.reason })
  }
  const front = await frontPage({ cfg, items, sections, leadItem, log })
  // 把「为什么没成稿」记进台账：整期空掉时，读者不该只看到留白，
  // 还要能看出是归纳失败还是这周真的没事。
  const dropped = [...(front.dropped ?? [])]
  for (const [secId, sec] of sections) {
    if (!sec.threads?.length) dropped.push(`section:${secId}:${sec.reason ?? 'no-thread'}`)
  }
  if (front.reason) dropped.push(`front:${front.reason}`)
  return {
    weekly: { ...front, sections: Object.fromEntries(sections), dropped },
    stats: { threads: threadsOk, sectionDrops },
  }
}
