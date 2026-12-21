// fetch.mjs —— 并行抓取 + 24 小时窗过滤 + 归一化（信源注册表 → 统一条目）
//
// 两条硬纪律（同 ai-daily）：
// 1. **单源失败不拖垮整批**：每源独立 try/catch，失败记「失败 + 原因」，其余照常。
// 2. **失败不是 0 条**：失败在产物里显示为「失败」（count=null），不是「0 条」。
//
// RSS/Atom 解析走 @feuille/core 的 feed 模块（core.feed，与 ai-daily 共用同一份
// 容错解析器），本文件只做本产线特有的事：24 小时窗、聚合源标题清洗、归一化。
import {
  parseFeed, normalizeQuotes, itemId, SUMMARY_CAP,
} from '../../../packages/core/src/feed.ts'
import { SOURCES, SOURCE_BY_ID } from './sources.mjs'

const UA = 'objective-news/1.0 (+https://github.com/feuille)'
const TIMEOUT_MS = 20_000
/** 单源条数上限（编辑配额）：防一家通讯社刷屏。 */
const MAX_ITEMS_PER_SOURCE = 12
/** 时钟偏斜容忍：发布时间允许比 now 晚 60 分钟。 */
const FUTURE_SKEW_MS = 60 * 60_000

/**
 * Google News 条目标题尾巴「 - 媒体名」剥离（实测：'… - Al Jazeera'）。
 * 用最后一个 ' - ' 切——标题正文里也可能有连字符。
 */
export function cleanGnewsTitle(title) {
  const t = String(title ?? '').trim()
  const i = t.lastIndexOf(' - ')
  if (i > 0 && t.length - i <= 42) {
    const src = t.slice(i + 3).trim()
    if (src && !/[.!?。！？]$/.test(src)) return t.slice(0, i).trim()
  }
  return t
}

/** 抓一批信源，返回 { items, sourceReports, since, now }。永不抛（除非参数非法）。 */
export async function fetchAll(sources = SOURCES, opts = {}) {
  const { windowHours = 24, now = Date.now(), fetcher = defaultFetch, maxItemsPerSource = MAX_ITEMS_PER_SOURCE } = opts
  const since = new Date(now - windowHours * 3600_000)
  const results = await Promise.all(sources.map((src) => fetchOne(src, { windowHours, now, fetcher, maxItemsPerSource, since })))
  const items = []
  const sourceReports = []
  for (const r of results) {
    items.push(...r.items)
    sourceReports.push({
      id: r.source.id,
      name: r.source.name,
      lang: r.source.lang,
      cc: r.source.cc,
      stance: r.source.stance,
      ok: r.ok,
      count: r.ok ? r.items.length : null, // 失败 → null，不是 0
      droppedUndated: r.droppedUndated ?? null,
      error: r.ok ? null : r.error,
    })
  }
  return { items, sourceReports, since: since.toISOString(), now: new Date(now).toISOString() }
}

async function fetchOne(source, opts) {
  const first = await fetchOneOnce(source, opts)
  if (first.ok) return first
  await new Promise((r) => setTimeout(r, 800))
  return fetchOneOnce(source, opts)
}

async function fetchOneOnce(source, { now, fetcher, maxItemsPerSource, since }) {
  try {
    const res = await fetcher(source.url, { source })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    const raw = parseFeed(text)
    if (raw.length === 0) throw new Error('empty-feed')
    const items = raw.map((r) => normalize(r, source)).filter((x) => x !== null)
    // 24 小时窗：无时间戳的条目不能证明落在窗内 → 丢弃并计数（不是静默丢）
    const undated = items.filter((x) => x.publishedAt === null)
    const inWindow = items.filter((x) => {
      if (x.publishedAt === null) return false
      const ts = Date.parse(x.publishedAt)
      return ts >= since.getTime() && ts <= now + FUTURE_SKEW_MS
    })
    let kept = inWindow
    if (kept.length > maxItemsPerSource) {
      kept = [...kept].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, maxItemsPerSource)
    }
    return { source, ok: true, items: kept, droppedUndated: undated.length, error: null }
  } catch (e) {
    return { source, ok: false, items: [], droppedUndated: null, error: errText(e) }
  }
}

async function defaultFetch(url) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, {
      signal: ac.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
      },
    })
  } finally {
    clearTimeout(timer)
  }
}

/** 原始条目 → 统一形状。缺标题或缺链接判死。 */
export function normalize(raw, source) {
  let title = normalizeQuotes(String(raw.title ?? '').replace(/\s+/g, ' '))
  if (source.kind === 'gnews') title = normalizeQuotes(cleanGnewsTitle(title))
  const url = String(raw.url ?? '').trim()
  if (!title || !/^https?:\/\//i.test(url)) return null
  const summary = normalizeQuotes(String(raw.summary ?? '').replace(/\s+/g, ' '))
  return {
    id: itemId(source.id, url),
    title,
    url,
    sourceId: source.id,
    sourceName: source.name,
    langId: source.lang,
    cc: source.cc,
    stance: source.stance,
    weight: source.weight,
    via: source.kind === 'gnews' ? 'google-news' : 'rss',
    publishedAt: raw.publishedAt ?? null,
    summary: summary.length > SUMMARY_CAP ? summary.slice(0, SUMMARY_CAP) + '…' : summary,
  }
}

function errText(e) {
  if (!e) return 'unknown'
  if (e.name === 'AbortError') return 'timeout'
  return String(e.message ?? e)
}

export { SOURCE_BY_ID }
