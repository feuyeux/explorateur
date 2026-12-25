// fetch.mjs —— 并行抓取 + 归一化（信源注册表 → 统一条目）
//
// **两条硬纪律**：
// 1. **单源失败不拖垮整批**（AGENTS.md 纪律 16）。每个信源独立 try/catch，
//    失败记为「失败 + 原因」，其余照常入册。日报少一家可以，日报整体挂掉不行。
// 2. **失败不是 0 条**（纪律 8）。失败在产物里显示为「失败」而不是「0 条」——
//    这两者的区别是读者以为「今天没有」，实际是「今天没抓到」。
//
// **RSS/Atom 解析上收到 @feuille/core 的 feed 模块（core.feed）**：objective-news
// 也要用同一份容错解析器（标签扫描 + 实体解码），按归属纪律两 skill 共同站在
// library 上。本文件继续 re-export 这些函数，既有 import 路径不变。
//
// 归一化后的条目形状（下游只认这一种）：
//   { id, title, url, sourceId, sourceName, section, lang, weight,
//     publishedAt (ISO 字符串 | null), summary (纯文本), meta }
import {
  parseFeed, stripTags, decodeEntities, htmlToText, normalizeQuotes,
  itemId, SUMMARY_CAP, fetchWithTimeout, fetchSources,
} from '../../../packages/core/src/feed.ts'
import { SOURCES, SOURCE_BY_ID } from './sources.mjs'

export {
  parseFeed, stripTags, decodeEntities, htmlToText, normalizeQuotes,
  itemId, SUMMARY_CAP,
}

const UA = 'ai-daily/1.0 (+https://github.com/ai-daily)'

/** 抓一批信源，返回 { items, sourceReports, since, now }。永不抛（除非参数非法）。 */
export async function fetchAll(sources = SOURCES, opts = {}) {
  const { windowHours = 48, now = Date.now(), fetcher = null } = opts
  const since = new Date(now - windowHours * 3600_000)

  const adaptedFetcher = fetcher
    ? async (url) => {
        const res = await fetcher(url, { source: sources.find((s) => resolveUrl(s, { since: new Date(now - (s.windowHours ?? windowHours) * 3600_000), now }) === url) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return { text: await res.text(), contentType: '' }
      }
    : (url) => fetchWithTimeout(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en,zh;q=0.8' } })

  const { items, sources: rawReports } = await fetchSources(sources, {
    windowHours,
    now,
    futureSkewMs: Number.POSITIVE_INFINITY,
    allowUndated: true,
    emptyIsError: false,
    maxItemsPerSource: 0, // 窗内条目先按时间倒序截 maxItems，再拼无时间戳条目（见下）
    fetcher: adaptedFetcher,
    retries: 1,
    retryDelayMs: 800,
    resolveUrl: (src, cutoffSec) => resolveUrl(src, { since: new Date(cutoffSec * 1000), now }),
    parseSource: (src, text) => (src.kind === 'rss' ? parseFeed(text) : parseJson(src.id, text)),
    buildItem: (raw, src) => normalize(raw, src),
    extraStatus: (src) => ({ section: src.section, lang: src.lang }),
  })

  const bySrc = new Map()
  for (const it of items) {
    if (!bySrc.has(it.sourceId)) bySrc.set(it.sourceId, [])
    bySrc.get(it.sourceId).push(it)
  }
  const srcMap = new Map(sources.map((s) => [s.id, s]))
  const finalItems = []
  const sourceReports = rawReports.map((rep) => {
    if (!rep.ok) {
      return { id: rep.id, name: rep.name, section: rep.section, lang: rep.lang, ok: false, count: null, error: rep.error }
    }
    const src = srcMap.get(rep.id)
    const list = bySrc.get(rep.id) ?? []
    let dated = list.filter((x) => x.publishedAt !== null)
    const undated = list.filter((x) => x.publishedAt === null)
    if (src?.maxItems && dated.length > src.maxItems) {
      dated = [...dated].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, src.maxItems)
    }
    const kept = [...dated, ...undated]
    finalItems.push(...kept)
    return { id: rep.id, name: rep.name, section: rep.section, lang: rep.lang, ok: true, count: kept.length, error: null }
  })

  return { items: finalItems, sourceReports, since: since.toISOString(), now: new Date(now).toISOString() }
}

/**
 * 注册表里的 URL 可带运行时占位：
 *   {SINCE}     —— 起始日期（YYYY-MM-DD），GitHub 的 created: 检索用
 *   {DATE}      —— 今天（YYYY-MM-DD），HF Daily Papers 的日期列表用
 *   {SINCE_UNIX}—— 起始时刻（Unix 秒），Algolia 的 numericFilters 用
 *   {MIN_STARS} —— star 阈值
 */
export function resolveUrl(source, opts = {}) {
  const now = opts.now ?? Date.now()
  const since = opts.since ?? new Date(now - 36 * 3600_000)
  const sinceStr = since.toISOString().slice(0, 10)
  const todayStr = new Date(now).toISOString().slice(0, 10)
  // ⚠️ 用 replaceAll 不用 replace：目前每个占位符在已注册的 URL 模板里都只
  // 出现一次，.replace() 够用；但占位符不止一次时 .replace() 只换第一个，
  // 后面的原样留在 URL 里（就是 standings.py 踩过的「占位符没填掉」那类
  // 坑，查起来都会先怪『页面结构变了』）。换 replaceAll 对现有单次占位符
  // 用法零行为差异，只是不再对未来的重复占位符按下隐患。
  return source.url
    .replaceAll('{SINCE}', sinceStr)
    .replaceAll('{DATE}', todayStr)
    .replaceAll('{SINCE_UNIX}', String(Math.floor(since.getTime() / 1000)))
    .replaceAll('{MIN_STARS}', String(opts.minStars ?? 60))
}

// ─────────────────────────────────────────────────────── JSON 适配器

/** 结构化信源各一个适配器；新增信源只在这里加分支。 */
export function parseJson(sourceId, text) {
  const data = JSON.parse(text)
  switch (sourceId) {
    case 'hf-papers':
      return (Array.isArray(data) ? data : []).map((row) => {
        const p = row?.paper ?? row ?? {}
        return {
          title: p.title ?? '',
          url: p.id ? `https://arxiv.org/abs/${p.id}` : (row?.paper?.url ?? ''),
          publishedAt: row?.publishedAt ?? p.publishedAt ?? null,
          summary: p.summary ?? '',
        }
      })
    case 'hf-models':
      return (Array.isArray(data) ? data : []).map((m) => ({
        title: `${m.modelId}${m.pipeline_tag ? `（${m.pipeline_tag}）` : ''}`,
        url: `https://huggingface.co/${m.modelId}`,
        publishedAt: m.createdAt ?? null,
        summary: [
          m.downloads ? `下载 ${m.downloads}` : null,
          m.likes ? `点赞 ${m.likes}` : null,
        ].filter(Boolean).join(' · '),
      }))
    case 'openrouter':
      return (data?.data ?? []).map((m) => ({
        title: m.id,
        url: `https://openrouter.ai/${m.id}`,
        publishedAt: m.created ? new Date(m.created * 1000).toISOString() : null,
        summary: [
          m.context_length ? `上下文 ${m.context_length}` : null,
          m.description ? m.description.slice(0, 200) : null,
        ].filter(Boolean).join(' · '),
      }))
    case 'hn-front':
    case 'hn-show':
      return (data?.hits ?? []).map((h) => ({
        // Show HN 的标题自带 "Show HN: " 前缀（HN 自己加的），那是**版块标记不是标题内容**
        // （实测 2026-12-01：13 条 Show HN 全部带这个前缀）。
        title: String(h.title ?? '').replace(/^Show HN:\s*/i, ''),
        url: h.url ?? (h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : ''),
        publishedAt: h.created_at ?? null,
        // **分数与评论数是元数据，不是内容**：塞进 summary 会被改写模型当成正文压缩，
        // 产出「Show HN 项目每月提供 100 个新鲜对抗测试，当前 1 分 0 评论」这种废话摘要
        // （实测 2026-12-01）。它们归到 meta，由渲染层单独显示。
        summary: '',
        meta: { points: h.points ?? null, comments: h.num_comments ?? null },
      }))
    case 'github-new':
      return (data?.items ?? []).map((r) => ({
        title: r.full_name ?? '',
        url: r.html_url ?? '',
        publishedAt: r.created_at ?? null,
        summary: [
          r.stargazers_count != null ? `★ ${r.stargazers_count}` : null,
          r.description ?? '',
        ].filter(Boolean).join(' · '),
      }))
    default:
      return []
  }
}

// ─────────────────────────────────────────────────────── 归一化

/** 把原始条目转成统一形状。缺标题或缺链接的条目直接判死（不是「空条目」）。 */
export function normalize(raw, source) {
  const title = normalizeQuotes(String(raw.title ?? '').replace(/\s+/g, ' '))
  const url = String(raw.url ?? '').trim()
  if (!title || !/^https?:\/\//i.test(url)) return null
  const summary = normalizeQuotes(String(raw.summary ?? '').replace(/\s+/g, ' '))
  return {
    id: itemId(source.id, url),
    title,
    url,
    sourceId: source.id,
    sourceName: source.name,
    section: source.section,
    lang: source.lang,
    weight: source.weight,
    publishedAt: raw.publishedAt ?? null,
    summary: summary.length > SUMMARY_CAP ? summary.slice(0, SUMMARY_CAP) + '…' : summary,
    meta: raw.meta ?? {},
  }
}

export { SOURCE_BY_ID }
