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
  itemId, SUMMARY_CAP,
} from '../../../packages/core/src/feed.ts'
import { SOURCES, SOURCE_BY_ID } from './sources.mjs'

export {
  parseFeed, stripTags, decodeEntities, htmlToText, normalizeQuotes,
  itemId, SUMMARY_CAP,
}

const UA = 'ai-daily/1.0 (+https://github.com/ai-daily)'

/** 单信源超时：慢源拖住整批比缺一家更糟。 */
const TIMEOUT_MS = 20_000

/** 抓一批信源，返回 { items, sourceReports }。永不抛（除非参数非法）。 */
export async function fetchAll(sources = SOURCES, opts = {}) {
  const { windowHours = 48, now = Date.now(), fetcher = defaultFetch } = opts
  const since = new Date(now - windowHours * 3600_000)
  const results = await Promise.all(
    sources.map((src) => fetchOne(src, { windowHours, now, fetcher })),
  )
  const items = []
  const sourceReports = []
  for (const r of results) {
    items.push(...r.items)
    sourceReports.push({
      id: r.source.id,
      name: r.source.name,
      section: r.source.section,
      lang: r.source.lang,
      ok: r.ok,
      count: r.ok ? r.items.length : null,   // 失败 → null，不是 0
      error: r.ok ? null : r.error,
    })
  }
  return { items, sourceReports, since: since.toISOString(), now: new Date(now).toISOString() }
}

/**
 * 抓一个信源（带一次重试）。
 *
 * 2026-12-05 周报实测：29 家信源里 3 家报「fetch failed」（Microsoft Research /
 * The Verge / SemiAnalysis），同一时刻手工 curl 是通的——瞬时网络失败，不是源站没了。
 * 不重试的代价是整期少三家，而版面上只会显示「失败」，读者看到的是残缺。
 * **只重试一次**：连试两次不收敛就是真坏了，继续重试只会把跑批拖长。
 */
async function fetchOne(source, opts) {
  const first = await fetchOneOnce(source, opts)
  if (first.ok) return first
  await new Promise((r) => setTimeout(r, 800))
  return fetchOneOnce(source, opts)
}

/** 抓一个信源。失败返回 { ok:false, error }，不抛。 */
async function fetchOneOnce(source, { windowHours, now, fetcher }) {
  try {
    // **每个信源可以有自己的时间窗**（source.windowHours，默认用全局的）。
    // 原因：不同信源的更新节奏差一个数量级——
    //   · arXiv 的公布有**一天延迟**（今天宣布的批次，updated 还停在昨天）
    //   · HF Daily Papers 收录的是**若干天前**的论文（按 curated 列表发布）
    //   · NVIDIA / Apple ML 一周才更一篇
    // 拿同一个 36 小时窗去套所有源，arXiv 每天必然是 0 条——
    // 「有信源但抓不到」和「今天真的没有」在产物里长得一样，那不行。
    const srcWindow = source.windowHours ?? windowHours
    const since = new Date(now - srcWindow * 3600_000)
    const url = resolveUrl(source, { since, now })
    const res = await fetcher(url, { source })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    const raw = source.kind === 'rss'
      ? parseFeed(text)
      : parseJson(source.id, text)
    const items = raw
      .map((r) => normalize(r, source))
      .filter((x) => x !== null)
    let inWindow = items.filter((x) => x.publishedAt !== null && new Date(x.publishedAt) >= since)
    // **单源条数上限**（source.maxItems）：arXiv 一天上百篇，全收的话
    // 「论文研究」一版就吃掉整份日报，其他版被挤掉。按最新在前截断。
    // 这不是「相关性过滤」（那些进 filtered 留痕），是**编辑配额**——
    // 所以截掉的条数不进 filtered 段，只在源台账里看得到该源取了多少。
    if (source.maxItems && inWindow.length > source.maxItems) {
      inWindow = [...inWindow]
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
        .slice(0, source.maxItems)
    }
    // 无时间戳的条目不丢：它们单列进「无时间戳」，由上层决定要不要收。
    const undated = items.filter((x) => x.publishedAt === null)
    return { source, ok: true, items: [...inWindow, ...undated], error: null }
  } catch (e) {
    return { source, ok: false, items: [], error: errText(e) }
  }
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

/** 默认抓取器：带超时与自定义 UA。 */
async function defaultFetch(url, { source }) {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, {
      signal: ac.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        Accept: 'application/rss+xml, application/atom+xml, application/xml, application/json, text/xml, */*',
        'Accept-Language': 'en,zh;q=0.8',
      },
    })
  } finally {
    clearTimeout(timer)
  }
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

function errText(e) {
  if (!e) return 'unknown'
  if (e.name === 'AbortError') return 'timeout'
  return String(e.message ?? e)
}

export { SOURCE_BY_ID }
