// content.mjs —— 「版面写的是什么」这一层的判定：资讯本身 vs 信源视角
// 通用判定原语由 @feuille/core grounding 提供；本文件保留 AI 行业信源主语正则与 displaySummary。
import {
  degenerate,
  metaPerspective as coreMetaPerspective,
  usableMaterial as coreUsableMaterial,
} from '../../../packages/core/src/grounding.ts'

export { degenerate }

const SOURCE_SUBJECT = /^(?:InfoQ\s*中文|InfoQ|Show\s*HN|Hacker\s*News|量子位|雷峰网|TechCrunch|The\s*Verge|Ars\s*Technica|MIT\s*Tech\s*Review|The\s*Decoder|MarkTechPost|SemiAnalysis|arXiv|HuggingFace|OpenAI\s*News|OpenAI\s*Blog)(?:中文)?\s*(?:呈现|发布|收录|报道|推出|分享|介绍|登载|刊发|发文)/

const AI_META_OPTS = {
  sourceSubjectRe: SOURCE_SUBJECT,
  checkCurrentScore: true,
  clauseSplitRe: /[，,；;]/,
}

export function metaPerspective(text) {
  return coreMetaPerspective(text, AI_META_OPTS)
}

export function usableMaterial(raw) {
  return coreUsableMaterial(raw, AI_META_OPTS)
}

/** 台账与页面共用的摘要选取口径：summaryZh → summary → 空串（留白）。 */
export function displaySummary(item) {
  const zh = String(item?.summaryZh ?? '').trim()
  if (zh && !metaPerspective(zh).hit && !degenerate(zh)) return zh
  const raw = String(item?.summary ?? '').trim()
  if (raw && !metaPerspective(raw).hit && !degenerate(raw)) return raw
  return ''
}
