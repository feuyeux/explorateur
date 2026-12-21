// cluster.mjs —— 跨源聚簇去重 + 排序打分（确定性，不调模型）
//
// 同一事件被多家报道 → 合成一条，记下「另有 N 家报道」（also[]）。
// 判据是标题相似度（词集 Jaccard）或链接相同，对无空格文字（日语）回落到
// 字符二元组 Dice 相似度。宁可少合并不错误合并：误合会把两家不同报道并成一条。

const STOP = new Set([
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

function tokens(title) {
  const s = String(title ?? '').toLowerCase()
  const words = s.match(/[\p{L}\p{N}]+/gu) ?? []
  return new Set(words.filter((w) => w.length >= 3 && !STOP.has(w)))
}

function bigrams(s) {
  const t = String(s ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
  const out = new Set()
  for (let i = 0; i + 1 < t.length; i++) out.add(t.slice(i, i + 2))
  return out
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

function dice(a, b) {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return (2 * inter) / (a.size + b.size)
}

/** 两条来自同一语种的条目是否描述同一件事。 */
export function sameStory(a, b) {
  if (a.url && b.url && a.url === b.url) return true
  if (a.langId !== b.langId) return false
  const ta = tokens(a.title)
  const tb = tokens(b.title)
  if (ta.size >= 2 && tb.size >= 2) return jaccard(ta, tb) >= 0.5
  return dice(bigrams(a.title), bigrams(b.title)) >= 0.55
}

/**
 * 聚类：返回 { clusters, dropped }。
 * cluster 形状 = 代表条目 + { also: [{url, sourceId, sourceName}], weightSum, sources:[id…] }
 */
export function clusterItems(items) {
  const clusters = []
  let dropped = 0
  for (const it of items) {
    let hit = null
    for (const c of clusters) {
      if (c.sources.includes(it.sourceId) && sameStory(c, it) && c.url === it.url) { hit = c; break }
      if (sameStory(c, it)) { hit = c; break }
    }
    if (!hit) {
      clusters.push({ ...it, also: [], sources: [it.sourceId], weightSum: it.weight ?? 0.8 })
      continue
    }
    dropped += 1
    hit.also.push({ url: it.url, sourceId: it.sourceId, sourceName: it.sourceName })
    hit.weightSum += (it.weight ?? 0.8)
    if (!hit.sources.includes(it.sourceId)) hit.sources.push(it.sourceId)
    // 代表条目取权重更高的信源（更权威）；权重相同保留先到的
    if ((it.weight ?? 0) > (hit.weight ?? 0)) {
      const keepAlso = hit.also
      const keepSources = hit.sources
      const keepWeight = hit.weightSum
      Object.assign(hit, it)
      hit.also = keepAlso
      hit.sources = keepSources
      hit.weightSum = keepWeight
    }
  }
  return { clusters, dropped }
}

/** 排序打分：跨源覆盖权重和 + 跨源家数奖励 + 时效（24h 线性衰减）。 */
export function scoreCluster(c, { now = Date.now() } = {}) {
  const ageH = c.publishedAt ? Math.max(0, (now - Date.parse(c.publishedAt)) / 3600_000) : 24
  const recency = Math.max(0, 1 - ageH / 24)
  return (c.weightSum ?? c.weight ?? 0.8) + (c.also?.length ?? 0) * 1.2 + recency
}
