// feed.ts — RSS/Atom 容错解析与文本清洗（library 模块）
//
// **没有 XML 依赖**：标签扫描 + 实体解码足够抽出日报/新闻需要的字段（标题 / 链接 /
// 时间 / 摘要），引一个 XML 库反而多一份依赖与一份「库版本变了输出就变了」的
// 不可复现性。
//
// 本模块此前住在 skills/ai-daily/scripts/fetch.mjs；「12 语客观新闻」也要用同一份
// 解析，按归属纪律（skills 之间不许横向伸手，只能共同站在 library 上）上收为
// core.feed。ai-daily 的 fetch.mjs 继续 re-export 这些函数，既有 import 路径不变。

export interface FeedEntry {
  title: string
  url: string
  publishedAt: string | null
  summary: string
}

/** 取出所有 <item> / <entry> 块。 */
export function parseFeed(xml: string): FeedEntry[] {
  if (typeof xml !== 'string' || xml.length === 0) return []
  const blocks: string[] = []
  const re = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) blocks.push(m[2]!)
  const out: FeedEntry[] = []
  for (const b of blocks) {
    const title = pickText(b, ['title'])
    const link = pickLink(b)
    if (!title || !link) continue
    out.push({
      title,
      url: link,
      publishedAt: pickDate(b),
      summary: pickText(b, ['description', 'summary', 'content', 'encoded']),
    })
  }
  return out
}

/** 取第一个非空标签文本（剥 CDATA 与实体）。 */
function pickText(block: string, tags: string[]): string {
  for (const tag of tags) {
    const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block)
    if (!m) continue
    const raw = m[1]!
    const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(raw)
    const text = cdata ? cdata[1]! : raw
    const clean = htmlToText(text)
    if (clean) return clean
  }
  return ''
}

/** Atom 的 link 是属性 href；RSS 的 link 是文本。 */
function pickLink(block: string): string {
  const href = /<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i.exec(block)
  if (href) return href[1]!.trim()
  const alt = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block)
  if (alt) {
    const t = decodeEntities(stripTags(alt[1]!)).trim()
    if (t) return t
  }
  const guid = /<guid\b[^>]*>([\s\S]*?)<\/guid>/i.exec(block)
  if (guid) {
    const t = decodeEntities(stripTags(guid[1]!)).trim()
    if (/^https?:\/\//i.test(t)) return t
  }
  return ''
}

/** 时间字段名各家不一（pubDate / published / updated / dc:date）。 */
function pickDate(block: string): string | null {
  for (const tag of ['pubDate', 'published', 'updated', 'dc:date', 'date', 'lastBuildDate']) {
    const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block)
    if (!m) continue
    const t = decodeEntities(stripTags(m[1]!)).trim()
    const ts = Date.parse(t)
    if (!Number.isNaN(ts)) return new Date(ts).toISOString()
  }
  return null
}

export function stripTags(html: string): string {
  return String(html).replace(/<[^>]*>/g, ' ')
}

export function decodeEntities(s: string): string {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&amp;/g, '&')
}

/**
 * HTML → 纯文本。**两轮**「剥标签 → 解实体」。
 *
 * **为什么两轮**：有些 RSS 把 HTML 双重转义后再塞进 description
 * （`&lt;div align=&quot;right&quot;&gt;…`）。单轮只解实体的话，标签会**变成真的标签**
 * 然后原样显示在页面上——实测 InfoQ 中文 2026-12-01 的摘要里就带着
 * `<div align="right"><a href='…'>点击查看原文</a></div>` 整段源码。
 * 解完实体再剥一轮，标签才真正消失。
 *
 * 顺带去掉两类尾巴：
 *   · 「点击查看原文 / 阅读全文 / Continue reading」——导流按钮，不是内容
 *   · 「The article X appeared first on The Decoder.」——The Decoder 的版权尾巴
 */
export function htmlToText(html: string): string {
  let t = String(html)
  for (let i = 0; i < 2; i++) {
    t = stripTags(t)
    t = decodeEntities(t)
  }
  return t
    .replace(/\s*The (?:article|post|study|report|piece) [^.]{0,140} appeared first on [^.]+\.\s*$/i, '')
    .replace(/点击查看原文|阅读全文|查看全文|Continue reading|Read more|Read the full story/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 弯引号 → 直引号。
 *
 * **为什么**：U+2019（’）在中文衬线字体里是**全角**字形（中文排版惯例），
 * 于是英文标题里的 `Anthropic’s` 会被渲染成 `Anthropic’ s`——撇号后面凭空多一格。
 * 盘上的 HTML 是对的（`Here’s what…`），错的是**渲染**。
 * 统一成 ASCII 直引号后，任何字体下都是半角，问题在数据层就消失。
 */
export function normalizeQuotes(s: string): string {
  return String(s)
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/** 条目 id：来源 + 链接（去跟踪参数）——同一封信源里同一条只算一条。 */
export function itemId(sourceId: string, url: string): string {
  const clean = String(url)
    .replace(/[?&](utm_[^=]*|ref|source|fbclid|gclid)=[^&]*/gi, '')
    .replace(/[?&]$/, '')
  return `${sourceId}:${clean}`
}

/**
 * 摘要的**数据层**上限：800 字符。
 *
 * 中文媒体的 description 常常是**整篇正文**（实测雷峰网一条 3000+ 字）。
 * 全量留着会让台账变成几十兆，也让下游 LLM 看到大段无关内容。
 * 800 足够「数字对账 + 摘要生成」用（改写层实际只看前 400 字符）。
 * 展示层的截断另算（见 render.mjs 的 clip）。
 */
export const SUMMARY_CAP = 800

// ─────────────────────────────────────────────────────── 通用并行抓源引擎

export const DEFAULT_FETCH_TIMEOUT_MS = 20_000

export function errText(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string } } | null
  if (err?.name === 'AbortError') return 'timeout'
  const msg = err?.message ?? String(e)
  const code = err?.cause?.code ?? err?.cause?.message
  return code && !msg.includes(code) ? `${msg} (${code})` : msg
}

export type TextFetcher = (url: string) => Promise<{ text: string; contentType: string }>

export async function fetchWithTimeout(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<{ text: string; contentType: string }> {
  const { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, headers = {} } = opts
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: ac.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'feuille-feed/1.0 (+https://local)',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json, text/xml;q=0.9, */*;q=0.5',
        ...headers,
      },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return { text: await res.text(), contentType: res.headers.get('content-type') ?? '' }
  } finally {
    clearTimeout(timer)
  }
}

/** 单源抓取：瞬时网络抖动重试一次，两次仍失败则抛出。 */
export async function fetchOneWithRetry(
  url: string,
  fetcher: TextFetcher = (u) => fetchWithTimeout(u),
  opts: { retries?: number; retryDelayMs?: number } = {},
): Promise<{ text: string; contentType: string }> {
  const { retries = 1, retryDelayMs = 800 } = opts
  let lastErr: unknown
  for (let i = 0; i <= retries; i++) {
    try {
      return await fetcher(url)
    } catch (e) {
      lastErr = e
      if (i < retries) await new Promise((r) => setTimeout(r, retryDelayMs))
    }
  }
  throw lastErr
}

export interface SourceStatus {
  id: string
  name: string
  url: string
  ok: boolean
  count: number | null
  error: string | null
  droppedUndated?: number
  [extra: string]: unknown
}

export interface FetchSourcesOptions<S extends { id: string; name: string; url: string }, T> {
  windowHours?: number
  now?: number
  futureSkewMs?: number
  allowUndated?: boolean
  emptyIsError?: boolean
  maxItemsPerSource?: number
  fetcher?: TextFetcher
  retries?: number
  retryDelayMs?: number
  resolveUrl?: (src: S, cutoffSec: number) => string
  parseSource?: (src: S, text: string, contentType: string) => FeedEntry[]
  buildItem: (raw: FeedEntry, src: S) => T | null
  extraStatus?: (src: S) => Record<string, unknown>
}

/**
 * 并行抓全部信源：单源失败绝不拖垮整批，失败计 `ok: false, count: null`（纪律 8/16）。
 */
export async function fetchSources<S extends { id: string; name: string; url: string }, T>(
  sources: readonly S[],
  opts: FetchSourcesOptions<S, T>,
): Promise<{ items: T[]; sources: SourceStatus[] }> {
  const {
    windowHours = 24,
    now = Date.now(),
    futureSkewMs = 60 * 60_000,
    allowUndated = false,
    emptyIsError = false,
    maxItemsPerSource = 0,
    fetcher = (u) => fetchWithTimeout(u),
    retries = 1,
    retryDelayMs = 800,
    resolveUrl = (s) => s.url,
    parseSource = (_s, text) => parseFeed(text),
    buildItem,
    extraStatus = () => ({}),
  } = opts

  const defaultCutoffMs = now - windowHours * 3600_000
  const maxFutureMs = now + futureSkewMs
  const items: T[] = []
  const statuses: SourceStatus[] = []

  const results = await Promise.all(sources.map(async (src) => {
    const srcWindowH = (src as unknown as { windowHours?: number }).windowHours ?? windowHours
    const cutoffMs = now - srcWindowH * 3600_000
    const cutoffSec = Math.floor(cutoffMs / 1000)
    const url = resolveUrl(src, cutoffSec)
    const extra = extraStatus(src)
    try {
      const { text, contentType } = await fetchOneWithRetry(url, fetcher, { retries, retryDelayMs })
      const raw = parseSource(src, text, contentType)
      if (emptyIsError && raw.length === 0) {
        return {
          status: { id: src.id, name: src.name, url: src.url, ...extra, ok: false, count: null, error: 'empty-feed' } as SourceStatus,
          items: [] as T[],
        }
      }
      let droppedUndated = 0
      const kept: T[] = []
      const srcCap = (src as unknown as { maxItems?: number }).maxItems ?? maxItemsPerSource
      for (const r of raw) {
        if (!r.publishedAt) {
          if (!allowUndated) { droppedUndated++; continue }
        } else {
          const ts = Date.parse(r.publishedAt)
          if (Number.isNaN(ts)) {
            if (!allowUndated) { droppedUndated++; continue }
          } else if (ts < (srcWindowH ? cutoffMs : defaultCutoffMs) || ts > maxFutureMs) {
            continue
          }
        }
        const built = buildItem(r, src)
        if (!built) continue
        kept.push(built)
        if (srcCap > 0 && kept.length >= srcCap) break
      }
      return {
        status: {
          id: src.id, name: src.name, url: src.url, ...extra,
          ok: true, count: kept.length, error: null,
          ...(droppedUndated > 0 ? { droppedUndated } : {}),
        } as SourceStatus,
        items: kept,
      }
    } catch (e) {
      return {
        status: {
          id: src.id, name: src.name, url: src.url, ...extra,
          ok: false, count: null, error: errText(e),
        } as SourceStatus,
        items: [] as T[],
      }
    }
  }))

  for (const r of results) {
    statuses.push(r.status)
    items.push(...r.items)
  }
  return { items, sources: statuses }
}
