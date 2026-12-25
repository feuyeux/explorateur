// facts.ts — 全仓统一的数字溯源表抽取（library 模块）。
//
// 支持三种既有的 facts.json 形态，避免各产线各自写一份互不兼容的解析器：
//   1. 嵌套对象（league-weekly-report / series）：{ facts: { ... } } 或顶层对象
//   2. music-facts/v1：{ $schema: 'music-facts/v1', numbers: [{ key, value, ... }] }
//   3. tech-explainer 数组：[{ id, value, beats, source }]
//
// `feuille copy check --facts` 消费本函数，从而一次打通全部产线的数字溯源。

const NUM_RE = /\d+(?:\.\d+)?/g

function collectFromPrimitive(v: unknown, out: Set<string>): void {
  if (typeof v === 'number' && Number.isFinite(v)) {
    out.add(String(v))
    return
  }
  if (typeof v === 'string') {
    for (const m of v.matchAll(NUM_RE)) out.add(m[0]!)
  }
}

function walkFlatObject(obj: unknown, out: Set<string>): void {
  if (obj === null || obj === undefined) return
  if (typeof obj === 'number' || typeof obj === 'string') {
    collectFromPrimitive(obj, out)
    return
  }
  if (Array.isArray(obj) || typeof obj !== 'object') return
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k.startsWith('_') || k === '$schema' || k === 'sources') continue
    if (Array.isArray(v)) continue
    walkFlatObject(v, out)
  }
}

/** 从任意产线的 facts.json 文档抽取可用于发布词对账的数字集合（原始数字串）。 */
export function extractFactNumbers(doc: unknown): Set<string> {
  const out = new Set<string>()
  if (doc === null || doc === undefined) return out

  // 形态 3：tech-explainer 顶层数组 [{ id, value, beats, source }]
  if (Array.isArray(doc)) {
    for (const row of doc) {
      if (row && typeof row === 'object' && 'value' in row) {
        collectFromPrimitive((row as { value?: unknown }).value, out)
      }
    }
    return out
  }

  if (typeof doc !== 'object') return out
  const rec = doc as Record<string, unknown>

  // 形态 2：music-facts/v1（numbers[]）
  if (Array.isArray(rec['numbers'])) {
    for (const row of rec['numbers']) {
      if (row && typeof row === 'object' && 'value' in row) {
        collectFromPrimitive((row as { value?: unknown }).value, out)
      }
    }
  }

  // 形态 1：平铺 / 嵌套对象（{ facts: { ... } } 或顶层字段）
  const scope = rec['facts'] && typeof rec['facts'] === 'object' && !Array.isArray(rec['facts'])
    ? rec['facts']
    : rec
  walkFlatObject(scope, out)
  return out
}
