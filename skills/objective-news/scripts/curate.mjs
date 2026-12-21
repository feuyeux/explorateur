// curate.mjs —— LLM 改写层（目标语摘要 + 中文对照摘要）
//
// **只改措辞，不改事实**：模型把原文标题/摘要压成两句——目标语一句（中性事实句）
// 与中文对照一句。所有数字必须能在原文（标题+摘要）找到（grounded），
// 命中信源视角（metaPerspective）或退化输出 → 整条退回原文标题，不修补。
//
// 标题一律用原文标题，不经模型（避免改写标题带来的立场/事实偏移）。
//
// 网关：仓库根 `.env`（缺省回落到 `config/.env`）的 LLM_FUYAO_*，OpenAI 兼容
// /chat/completions；环境变量优先于文件。凭据不落盘、不进日志。
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { normalizeQuotes } from '../../../packages/core/src/feed.ts'
import { degenerate, metaPerspective, usableMaterial, grounded } from './objectivity.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(here, '..', '..', '..')

/** 从仓库根 .env 读凭据；根 .env 不存在时回落到 config/.env。 */
export function loadEnv() {
  const p = existsSync(join(REPO, '.env')) ? join(REPO, '.env') : join(REPO, 'config', '.env')
  if (!existsSync(p)) return {}
  const out = {}
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!m) continue
    out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

/** 网关配置：环境变量优先于文件。默认模型 fuyao-coding（同 ai-daily）。 */
export function gatewayConfig(env = loadEnv()) {
  const base = process.env.LLM_FUYAO_BASE_URL || env.LLM_FUYAO_BASE_URL
  const key = process.env.LLM_FUYAO_API_KEY || env.LLM_FUYAO_API_KEY
  const model = process.env.LLM_FUYAO_MODEL || env.LLM_FUYAO_MODEL || 'fuyao-coding'
  return { base, key, model, available: Boolean(base && key) }
}

export async function chat(cfg, messages, { maxTokens = 4096, temperature = 0.2, timeoutMs = 240_000, extraBody = null } = {}) {
  if (!cfg.available) throw new Error('gateway unavailable')
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const body = { model: cfg.model, messages, max_tokens: maxTokens, temperature }
    // vLLM 的思维链开关：开着时 reasoning token 会吃光 max_tokens（实测 2026-12-21：
    // 10 条一批 + 4096 额度 → 9/12 批 content 为空；关掉后 reasoning_tokens=0，正常出 JSON）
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
    if (typeof content !== 'string' || !content.trim()) throw new Error('gateway returned empty content')
    return content
  } finally {
    clearTimeout(timer)
  }
}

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

const LANG_HINT = {
  en: 'English', de: 'German (Deutsch)', fr: 'French (Français)', es: 'Spanish (Español)',
  ru: 'Russian (Русский)', el: 'Greek (Ελληνικά)', hi: 'Hindi (हिन्दी)', ar: 'Arabic (العربية)',
  he: 'Hebrew (עברית)', ja: 'Japanese (日本語)', ko: 'Korean (한국어)', it: 'Italian (Italiano)',
}

/**
 * 批量改写：按语种分批（每批最多 10 条），串行（网关是本地 vLLM，同 ai-daily：
 * 并发会饿死）。输入 items（已选稿），输出新数组带 summaryNative / summaryZh / fallback。
 */
export async function curate(items, opts = {}) {
  const cfg = opts.cfg ?? gatewayConfig()
  const out = items.map((c) => ({ ...c, summaryNative: null, summaryZh: null, fallback: null }))
  const indexOf = new Map(items.map((c, i) => [c.id, i]))
  if (!cfg.available) {
    for (const c of out) c.fallback = 'gateway-unavailable'
    return { items: out, usedGateway: false, reason: 'gateway-unavailable', okBatches: 0, failedBatches: 0, totalBatches: 0 }
  }

  const byLang = new Map()
  for (const c of items) {
    if (!byLang.has(c.langId)) byLang.set(c.langId, [])
    byLang.get(c.langId).push(c)
  }
  const batches = []
  for (const [langId, list] of byLang) {
    for (let i = 0; i < list.length; i += 10) batches.push({ langId, list: list.slice(i, i + 10) })
  }

  let okBatches = 0
  let reason = null
  let done = 0

  for (const { langId, list } of batches) {
    const numbered = list.map((c, j) => {
      const mat = usableMaterial(c.summary)
      return {
        n: j + 1,
        title: c.title,
        detail: mat.ok ? String(c.summary ?? '').slice(0, 400) : '',
      }
    })
    const langName = LANG_HINT[langId] ?? langId
    const prompt = [
      '你是新闻编辑。把下面每条新闻素材写成两句居中、只陈述事实的摘要。',
      '严格规则：',
      `1. summaryNative 用 ${langName} 写（与原文同语种），一句话或两句话，≤160 字符；概括发生了什么（谁/何时/何地/做了什么）。`,
      '2. summaryZh 用简体中文写一句话对照摘要，≤50 个汉字。',
      '3. 只做压缩/翻译，不得补充素材没有的事实、数字、人名、机构名或结论；不得评论、推测、预测。',
      '4. 输出里的任何数字必须在 title 或 detail 中原样出现；素材没有数字就不要写数字。',
      '5. 禁止以「本文/文章/报道/内容/This article/The report」为主语描述信源自述；写新闻本身。',
      '6. 不要写「据报道」「消息称」开头的套话——直接写发生了什么。',
      '7. detail 为空时只根据 title 概括；若标题信息极少，summaryNative 就写一句话的朴素事实，summaryZh 写对应中文，不要编造。',
      '8. 只输出 JSON 数组，不要任何解释文字。',
      '输入：',
      JSON.stringify(numbered),
      '输出格式：',
      JSON.stringify([{ n: 1, summaryNative: '...', summaryZh: '...' }]),
    ].join('\n')
    try {
      const raw = await chatWithRetry(cfg, [
        { role: 'system', content: '你只输出 JSON 数组。' },
        { role: 'user', content: prompt },
      ], {
        maxTokens: 8192,
        temperature: 0.15,
        timeoutMs: 240_000,
        extraBody: { chat_template_kwargs: { enable_thinking: false } },
      })
      const arr = extractJsonArray(raw)
      if (!arr) { reason = 'json-parse-failed'; continue }
      okBatches += 1
      const byN = new Map(arr.map((x) => [Number(x.n), x]))
      for (const [j, c] of list.entries()) {
        const idx = indexOf.get(c.id)
        if (idx === undefined) continue
        const got = byN.get(j + 1)
        const native = normalizeQuotes(String(got?.summaryNative ?? '')).trim()
        const zh = normalizeQuotes(String(got?.summaryZh ?? '')).trim()
        if (!native && !zh) { out[idx].fallback = 'missing-item'; continue }
        const srcText = `${c.title} ${c.summary ?? ''}`
        const g1 = grounded(native, srcText)
        const g2 = grounded(zh, srcText)
        if (!g1.ok || !g2.ok) {
          out[idx].fallback = `ungrounded:${[...g1.missing, ...g2.missing].join(',')}`
          continue
        }
        const mpN = metaPerspective(native)
        const mpZ = metaPerspective(zh)
        if (mpN.hit || mpZ.hit) {
          out[idx].fallback = `meta-perspective:${mpN.hit ? mpN.id : mpZ.id}`
          continue
        }
        if (native && !degenerate(native)) out[idx].summaryNative = native.slice(0, 200)
        if (zh && !degenerate(zh)) out[idx].summaryZh = zh.slice(0, 80)
        if (!out[idx].summaryNative && !out[idx].summaryZh) out[idx].fallback = 'empty-summary'
      }
    } catch (e) {
      reason = String(e.message ?? e)
    }
    done += 1
    if (opts.onProgress) opts.onProgress(done, batches.length)
  }

  return {
    items: out,
    usedGateway: okBatches > 0,
    reason: reason ?? null,
    okBatches,
    failedBatches: batches.length - okBatches,
    totalBatches: batches.length,
  }
}
