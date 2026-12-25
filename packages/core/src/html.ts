// html.ts — HTML 转义 / 链接抽取 / 占位符表 / 东八区日期 / ISO 周号 / 主模块守卫（library 模块）。
//
// 全仓唯一实现：供 ai-daily、objective-news、grammar-atlas、textlayer 等共用，
// 不在各 skill 里各抄一份 esc() / fmtDate() / PLACEHOLDERS / isMainModule()。
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { decodeEntities } from './feed.js'

/** 占位符词表（版面/文案门禁共用，命中即判未填完）。 */
export const PLACEHOLDERS: readonly string[] = [
  'TODO', 'TBD', 'FIXME', 'placeholder', '占位', '待填', '待补',
]

/** HTML 文本与属性值转义（全仓唯一实现）。 */
export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** 抽取 HTML 里全部 <a href="..."> 的解码后链接列表。 */
export function extractLinks(html: string): string[] {
  const out: string[] = []
  const re = /<a\b[^>]*\bhref="([^"]+)"/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(String(html ?? ''))) !== null) {
    out.push(decodeEntities(m[1]!))
  }
  return out
}

/** 按字符上限截断（按码位/字符数，带省略号；单行规整空白）。 */
export function clipText(s: unknown, max: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  return `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

/** 东八区（Asia/Shanghai）日期：YYYY-MM-DD。 */
export function formatDateCN(d: Date | string | number = new Date()): string {
  const dt = d instanceof Date ? d : new Date(d)
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt)
}

/** 东八区（Asia/Shanghai）日期时间：YYYY-MM-DD HH:mm。 */
export function formatDateTimeCN(d: Date | string | number = new Date()): string {
  const dt = d instanceof Date ? d : new Date(d)
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`
}

/** 日期（YYYY-MM-DD 或 Date）→ ISO 8601 周号（YYYY-WNN）。 */
export function isoWeek(dateInput: string | Date): string {
  const d = dateInput instanceof Date
    ? new Date(Date.UTC(dateInput.getUTCFullYear(), dateInput.getUTCMonth(), dateInput.getUTCDate()))
    : new Date(`${dateInput}T00:00:00Z`)
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil((((d.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

/**
 * 跨平台主模块守卫（Windows 反斜杠路径同样精确匹配）。
 * 绝不写 `import.meta.url === \`file://${process.argv[1]}\``（Windows 下永假）。
 */
export function isMainModule(metaUrl: string, argv1: string | undefined = process.argv[1]): boolean {
  if (!argv1) return false
  try {
    return pathToFileURL(resolve(argv1)).href === metaUrl
  } catch {
    return false
  }
}
