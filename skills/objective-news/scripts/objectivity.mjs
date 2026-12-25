// objectivity.mjs —— 客观性判据（通用原语由 @feuille/core grounding 提供，本文件只保留版面双语展示口径）
import {
  degenerate, metaPerspective as coreMetaPerspective, usableMaterial as coreUsableMaterial,
  numericTokens, grounded,
} from '../../../packages/core/src/grounding.ts'

export { degenerate, numericTokens, grounded }

export function metaPerspective(text) {
  return coreMetaPerspective(text, { checkCurrentScore: false })
}

export function usableMaterial(raw) {
  return coreUsableMaterial(raw, { checkCurrentScore: false })
}

/**
 * 台账与页面共用的摘要选取口径（两端必须同一函数）：
 *   中文对照优先中文摘要 summaryZh；被拒/缺失时退为中文标题直译 titleZh（保证每条都有中文对照）。
 * 合格则显示，不合格返回空串（留白）。
 */
export function displaySummaries(item) {
  const pick = (v) => {
    const s = String(v ?? '').trim()
    if (!s || degenerate(s) || metaPerspective(s).hit) return ''
    return s
  }
  const zh = pick(item?.summaryZh) || pick(item?.titleZh)
  return { native: pick(item?.summaryNative), zh }
}
