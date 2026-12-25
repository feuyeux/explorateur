// cluster.ts — 跨源去重聚簇与文本相似度（library 模块）。
//
// 供 ai-daily（classify/weekly）与 objective-news（cluster）共用：
//   · wordTokens / bigrams / jaccard / dice / textSimilarity
//   · sameStory / clusterStories（修正原 objective-news 权重替换时把胜出代表塞进自己 also[] 的缺陷）

export const DEFAULT_STOPWORDS: ReadonlySet<string> = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'will', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'its', 'his', 'her', 'their', 'they', 'them',
  'you', 'your', 'our', 'out', 'over', 'after', 'before', 'into', 'about', 'than',
  'more', 'most', 'says', 'said', 'new', 'news', 'update', 'updates', 'live',
  'a', 'an', 'of', 'to', 'in', 'on', 'at', 'by', 'as', 'is', 'it', 'be', 'or',
  'der', 'die', 'das', 'und', 'mit', 'von', 'den', 'dem', 'des', 'ein', 'eine', 'ist',
  'le', 'la', 'les', 'et', 'de', 'du', 'des', 'un', 'une', 'au', 'aux', 'en', 'est',
  'el', 'los', 'las', 'y', 'con', 'por', 'para', 'del', 'una', 'uno', 'es', 'se',
  'в', 'на', 'и', 'с', 'по', 'из', 'что', 'как', 'не', 'за', 'для', 'от', 'до',
  'το', 'τη', 'την', 'των', 'του', 'της', 'και', 'με', 'για', 'από', 'στο', 'στη',
  'और', 'के', 'की', 'का', 'में', 'से', 'को', 'पर', 'है', 'हैं', 'ने',
])

export function wordTokens(
  text: unknown,
  opts: { minLen?: number; stopWords?: ReadonlySet<string> } = {},
): Set<string> {
  const { minLen = 3, stopWords = DEFAULT_STOPWORDS } = opts
  const words = String(text ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return new Set(words.filter((w) => w.length >= minLen && !stopWords.has(w)))
}

export function bigrams(text: unknown): Set<string> {
  const t = String(text ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
  const out = new Set<string>()
  for (let i = 0; i + 1 < t.length; i++) out.add(t.slice(i, i + 2))
  return out
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

export function dice(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return (2 * inter) / (a.size + b.size)
}

/** 字符二元组 Jaccard 相似度（用于检查改写/周报复读）。 */
export function textSimilarity(a: unknown, b: unknown): number {
  return jaccard(bigrams(a), bigrams(b))
}

export interface ClusterableItem {
  title: string
  url: string
  sourceId: string
  sourceName?: string
  weight?: number
}

export interface AlsoRef {
  url: string
  sourceId: string
  sourceName?: string
}

export type ClusteredItem<T extends ClusterableItem> = T & {
  also: AlsoRef[]
  sources: string[]
  weightSum: number
}

export interface ClusterOptions<T extends ClusterableItem> {
  /** 同簇分组键（返回不同键的条目绝不合并，如按语种隔离）。 */
  groupKey?: (item: T) => string
  /** 词集 Jaccard 阈值（默认 0.5）。 */
  wordThreshold?: number
  /** 无空格文字回退的二元组 Dice 阈值（null 则禁用回退，默认 0.55）。 */
  bigramDiceThreshold?: number | null
  /** 词最小长度（默认 3）。 */
  minWordLen?: number
  /** 停用词表（默认 7 语种停用词）。 */
  stopWords?: ReadonlySet<string>
  /** 自定义 URL 规范化（默认原样比较）。 */
  normalizeUrl?: (url: string) => string
  /** 缺省条目权重（默认 0.8）。 */
  defaultWeight?: number
}

/** 判断两条条目是否描述同一事件。 */
export function sameStory<T extends ClusterableItem>(
  a: T,
  b: T,
  opts: ClusterOptions<T> = {},
): boolean {
  const {
    groupKey,
    wordThreshold = 0.5,
    bigramDiceThreshold = 0.55,
    minWordLen = 3,
    stopWords = DEFAULT_STOPWORDS,
    normalizeUrl = (u) => u,
  } = opts
  const ua = a.url ? normalizeUrl(a.url) : ''
  const ub = b.url ? normalizeUrl(b.url) : ''
  if (ua && ub && ua === ub) return true
  if (groupKey && groupKey(a) !== groupKey(b)) return false
  const ta = wordTokens(a.title, { minLen: minWordLen, stopWords })
  const tb = wordTokens(b.title, { minLen: minWordLen, stopWords })
  if (ta.size >= 2 && tb.size >= 2) return jaccard(ta, tb) >= wordThreshold
  if (bigramDiceThreshold !== null) {
    return dice(bigrams(a.title), bigrams(b.title)) >= bigramDiceThreshold
  }
  return false
}

/**
 * 跨源聚簇：同一事件合并为代表条目 + `also[]`。
 * 权重更高的条目胜出成为代表，**被替换下来的原代表**挪入 `also[]`（绝不把胜出代表
 * 自己留在 `also[]` 里，也不丢掉被替换的原代表）。
 */
export function clusterStories<T extends ClusterableItem>(
  items: readonly T[],
  opts: ClusterOptions<T> = {},
): { clusters: ClusteredItem<T>[]; dropped: number } {
  const defaultWeight = opts.defaultWeight ?? 0.8
  const clusters: ClusteredItem<T>[] = []
  let dropped = 0

  for (const it of items) {
    const hit = clusters.find((c) => sameStory(c, it, opts))
    if (!hit) {
      clusters.push({
        ...it,
        also: [],
        sources: [it.sourceId],
        weightSum: it.weight ?? defaultWeight,
      })
      continue
    }
    dropped += 1
    hit.weightSum += it.weight ?? defaultWeight
    if (!hit.sources.includes(it.sourceId)) hit.sources.push(it.sourceId)

    const pushAlso = (ref: AlsoRef) => {
      if (!hit.also.some((x) => x.url === ref.url && x.sourceId === ref.sourceId)) {
        hit.also.push(ref)
      }
    }

    if ((it.weight ?? 0) > (hit.weight ?? 0)) {
      const prevLead: AlsoRef = {
        url: hit.url,
        sourceId: hit.sourceId,
        ...(hit.sourceName !== undefined ? { sourceName: hit.sourceName } : {}),
      }
      const keepAlso = hit.also
      const keepSources = hit.sources
      const keepWeight = hit.weightSum
      Object.assign(hit, it)
      hit.also = keepAlso
      hit.sources = keepSources
      hit.weightSum = keepWeight
      if (prevLead.url !== hit.url || prevLead.sourceId !== hit.sourceId) {
        pushAlso(prevLead)
      }
    } else if (it.url !== hit.url || it.sourceId !== hit.sourceId) {
      pushAlso({
        url: it.url,
        sourceId: it.sourceId,
        ...(it.sourceName !== undefined ? { sourceName: it.sourceName } : {}),
      })
    }
  }
  return { clusters, dropped }
}
