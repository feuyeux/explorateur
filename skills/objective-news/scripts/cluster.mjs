// cluster.mjs —— 跨源聚簇去重 + 排序打分（聚簇核心由 @feuille/core cluster 提供）
import {
  sameStory as coreSameStory,
  clusterStories,
} from '../../../packages/core/src/cluster.ts'

const CLUSTER_OPTS = {
  groupKey: (x) => x.langId,
  wordThreshold: 0.5,
  bigramDiceThreshold: 0.55,
  defaultWeight: 0.8,
}

/** 两条来自同一语种的条目是否描述同一件事。 */
export function sameStory(a, b) {
  return coreSameStory(a, b, CLUSTER_OPTS)
}

/** 聚类：返回 { clusters, dropped }。权重更高者胜出为代表，原代表挪入 also[]。 */
export function clusterItems(items) {
  return clusterStories(items, CLUSTER_OPTS)
}

/** 排序打分：跨源覆盖权重和 + 跨源家数奖励 + 时效（24h 线性衰减）。 */
export function scoreCluster(c, { now = Date.now() } = {}) {
  const ageH = c.publishedAt ? Math.max(0, (now - Date.parse(c.publishedAt)) / 3600_000) : 24
  const recency = Math.max(0, 1 - ageH / 24)
  return (c.weightSum ?? c.weight ?? 0.8) + (c.also?.length ?? 0) * 1.2 + recency
}
