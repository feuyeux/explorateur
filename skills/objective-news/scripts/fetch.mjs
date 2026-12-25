// fetch.mjs —— 并行抓取 + 24 小时窗过滤 + 归一化（通用抓取引擎由 @feuille/core feed 提供）
import {
  parseFeed, normalizeQuotes, itemId, SUMMARY_CAP, fetchWithTimeout, fetchSources,
} from '../../../packages/core/src/feed.ts'
import { SOURCES, SOURCE_BY_ID } from './sources.mjs'

const UA = 'objective-news/1.0 (+https://github.com/feuille)'
const MAX_ITEMS_PER_SOURCE = 12
const FUTURE_SKEW_MS = 60 * 60_000

/** Google News 条目标题尾巴「 - 媒体名」剥离（实测：'… - Al Jazeera'）。 */
export function cleanGnewsTitle(title) {
  const t = String(title ?? '').trim()
  const i = t.lastIndexOf(' - ')
  if (i > 0 && t.length - i <= 42) {
    const src = t.slice(i + 3).trim()
    if (src && !/[.!?。！？]$/.test(src)) return t.slice(0, i).trim()
  }
  return t
}

/** 抓一批信源，返回 { items, sourceReports, since, now }。 */
export async function fetchAll(sources = SOURCES, opts = {}) {
  const { windowHours = 24, now = Date.now(), fetcher = null, maxItemsPerSource = MAX_ITEMS_PER_SOURCE } = opts
  const since = new Date(now - windowHours * 3600_000)

  // 兼容单测喂入的 Response-like fetcher(url, { source }) 与默认 fetchWithTimeout
  const adaptedFetcher = fetcher
    ? async (url) => {
        const res = await fetcher(url, { source: sources.find((s) => s.url === url) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return { text: await res.text(), contentType: '' }
      }
    : (url) => fetchWithTimeout(url, { headers: { 'User-Agent': UA } })

  const { items, sources: rawReports } = await fetchSources(sources, {
    windowHours,
    now,
    futureSkewMs: FUTURE_SKEW_MS,
    allowUndated: false,
    emptyIsError: true,
    maxItemsPerSource: 0, // 窗内先按时间倒序再裁 maxItemsPerSource（见下）
    fetcher: adaptedFetcher,
    retries: 1,
    retryDelayMs: 800,
    parseSource: (_s, text) => parseFeed(text),
    buildItem: (raw, src) => normalize(raw, src),
    extraStatus: (src) => ({ lang: src.lang, cc: src.cc, stance: src.stance }),
  })

  // 单源条数上限按发布时间倒序保留最新 N 条
  const bySrc = new Map()
  for (const it of items) {
    if (!bySrc.has(it.sourceId)) bySrc.set(it.sourceId, [])
    bySrc.get(it.sourceId).push(it)
  }
  const cappedItems = []
  const sourceReports = rawReports.map((rep) => {
    if (!rep.ok) {
      return {
        id: rep.id, name: rep.name, lang: rep.lang, cc: rep.cc, stance: rep.stance,
        ok: false, count: null, droppedUndated: null, error: rep.error,
      }
    }
    let kept = bySrc.get(rep.id) ?? []
    if (kept.length > maxItemsPerSource) {
      kept = [...kept].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, maxItemsPerSource)
    }
    cappedItems.push(...kept)
    return {
      id: rep.id, name: rep.name, lang: rep.lang, cc: rep.cc, stance: rep.stance,
      ok: true, count: kept.length, droppedUndated: rep.droppedUndated ?? 0, error: null,
    }
  })

  return { items: cappedItems, sourceReports, since: since.toISOString(), now: new Date(now).toISOString() }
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

export { SOURCE_BY_ID }
