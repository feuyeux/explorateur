// build_weekly.mjs —— 周报一条龙：选稿 → 改写 → 归纳 → 排版 → 门禁。
//
// 与日报共用抓取 / 相关性闸 / 跨源合并（在 build_daily.mjs 里跑完再进来），
// 从「选稿」开始分叉：日报全量成稿（一条一句话），周报只选几十条，
// 再让模型把它们归纳成主线、头条、要闻、脉络与数字——**周报的版面不是条目流**。
//
// 这里只做装配与落盘，归纳逻辑在 weekly.mjs，版面在 render_weekly.mjs，
// 判据在 check_weekly.mjs。
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'

import { SECTIONS, sectionById } from './sources.mjs'
import { curate, gatewayConfig } from './curate.mjs'
import { fmtDate } from './render.mjs'
import { pickWeekly, synthesizeWeekly, weeklyScore, materialsOf } from './weekly.mjs'
import { renderWeeklyIndex, renderWeeklySection } from './render_weekly.mjs'
import { checkWeekly } from './check_weekly.mjs'

/** 每版最多选多少条进候选池（不是成稿数：成稿由归纳决定）。 */
const PER_SECTION = 14

/**
 * 跑一期周报。
 *
 * @param {object} opts
 * @param {Array} opts.clusters 去重后的条目（分类已做）
 * @param {Array} opts.filtered 被相关性闸挡掉的条目（留痕）
 * @param {Array} opts.sourceReports 信源台账
 * @param {Array} opts.kept 收录条目（算每源收录数）
 * @param {number} opts.now
 * @param {number} opts.hours 窗口小时数
 * @param {string} opts.since 窗口起点 ISO
 * @param {string} opts.outDir
 * @param {boolean} opts.force
 * @param {string|null} opts.leadUrl 编辑指定的头条链接
 * @param {object} opts.issue {no, pageCount}
 */
export async function buildWeeklyIssue({ clusters, filtered, sourceReports, kept, now, hours, since, outDir, force, leadUrl }) {
  if (!clusters.length) {
    console.error('[周报] 窗口内没有取到可成稿的条目——不出报。')
    process.exit(3)
  }

  // ── 头条：编辑指定优先，否则按周尺度打分 ──
  let leadId = null
  if (leadUrl) {
    const hit = clusters.find((c) => c.url === leadUrl || (c.also ?? []).some((a) => a.url === leadUrl))
    if (!hit) {
      console.error(`[周报] --lead 指定的链接不在本期条目里：${leadUrl}`)
      process.exit(2)
    }
    leadId = hit.id
  }
  const sorted = [...clusters].sort((a, b) => weeklyScore(b, now) - weeklyScore(a, now))
  const leadPick = leadId ? sorted.find((c) => c.id === leadId) : sorted[0]
  if (!leadPick) {
    console.error('[周报] 找不到头条条目。')
    process.exit(3)
  }
  console.log(`[周报] 头条：${leadPick.title}`)

  // ── 选稿 ──
  const { bySection } = pickWeekly(clusters, { now, perSection: PER_SECTION, leadId: leadPick.id })
  const selected = [...bySection.values()].flat()
  console.log(`[周报] 选稿：${selected.length} 条（每版最多 ${PER_SECTION} 条，共 ${clusters.length} 条收录）`)

  // ── 改写（只改写选中的条目；周报不花 token 去改写台账里不印的条目）──
  const cfg = gatewayConfig()
  let curated = { items: clusters, usedGateway: false, okBatches: 0, failedBatches: 0 }
  if (cfg.available) {
    console.log(`[周报] 改写 ${selected.length} 条（${cfg.model}）…`)
    curated = await curate(clusters, {
      cfg, now, targets: selected, leadId: leadPick.id,
      onProgress: (done, total) => process.stdout.write(`\r[周报]   改写 ${done}/${total} 批`),
    })
    process.stdout.write('\n')
    console.log(`[周报] 改写完成：${curated.okBatches}/${curated.totalBatches ?? '?'} 批成功`)
  } else {
    console.log('[周报] 网关不可用：跳过改写，按原文出报')
  }

  const byId = new Map(curated.items.map((it) => [it.id, it]))
  const sections = SECTIONS.map((s, i) => ({
    ...s,
    pageNo: String(i + 2).padStart(2, '0'),
    pageFile: `p${String(i + 2).padStart(2, '0')}-${s.id}.html`,
    items: (bySection.get(s.id) ?? []).map((c) => {
      const it = byId.get(c.id) ?? c
      return { ...it, sectionName: s.name }
    }),
  }))
  const allItems = sections.flatMap((s) => s.items)
  const leadItem = allItems.find((it) => it.id === leadPick.id) ?? allItems[0]

  // ── 归纳 ──
  const { weekly, stats } = await synthesizeWeekly({
    bySection: new Map(sections.map((s) => [s.id, s.items])),
    items: allItems,
    leadItem,
    cfg,
    log: (m) => console.log(m),
  })

  // 头条兜底：归纳没过对账时，退回条目本身的摘要——宁可短，不可编。
  if (!weekly.lead || !weekly.lead.paragraphs?.length) {
    const sum = leadItem.summaryZh ?? leadItem.summary ?? ''
    weekly.lead = {
      paragraphs: [sum || leadItem.zhTitle || leadItem.title],
      items: [leadItem.id],
      fallback: 'synthesis-dropped',
    }
    console.log('[周报] 头条归纳未通过对账，退回条目摘要')
  }

  // ── 计数 ──
  const cited = new Set()
  for (const id of weekly.lead.items ?? []) cited.add(id)
  for (const b of weekly.briefs ?? []) for (const id of b.items ?? []) cited.add(id)
  for (const t of weekly.trends ?? []) for (const id of t.items ?? []) cited.add(id)
  for (const n of weekly.numbers ?? []) for (const id of n.items ?? []) cited.add(id)
  for (const sec of Object.values(weekly.sections ?? {})) {
    for (const t of sec.threads ?? []) for (const id of t.items ?? []) cited.add(id)
  }
  const keptBySource = new Map()
  for (const it of kept) keptBySource.set(it.sourceId, (keptBySource.get(it.sourceId) ?? 0) + 1)
  const okCount = sourceReports.filter((s) => s.ok).length
  const counts = {
    fetched: kept.length,
    items: clusters.length,
    selected: allItems.length,
    stories: cited.size,
    sourcesOk: okCount,
    sourcesTotal: sourceReports.length,
    sourcesFailed: sourceReports.length - okCount,
    crossSource: allItems.filter((c) => (c.also?.length ?? 0) > 0).length,
    filtered: filtered.length,
  }

  const issueNo = Number(argIssue() ?? 0) || isoWeek(now)
  const report = {
    edition: 'weekly',
    issueNo,
    generatedAt: new Date(now).toISOString(),
    nowMs: now,
    since,
    windowHours: hours,
    windowLabel: `${fmtDate(since, { month: '2-digit', day: '2-digit' })} — ${fmtDate(now, { month: '2-digit', day: '2-digit' })}`,
    tzLabel: 'UTC+8',
    counts,
    sections,
    pageCount: sections.length + 1,
    pageOf: new Map(sections.map((s) => [s.id, s.pageNo])),
    weekly,
    sources: sourceReports.map((s) => ({
      ...s,
      sectionName: sectionById(s.section)?.name ?? '',
      kept: keptBySource.get(s.id) ?? 0,
    })),
  }

  // ── 落盘 ──
  if (existsSync(outDir) && !force) {
    console.error(`[周报] 输出目录已存在：${outDir}\n       要覆盖请加 --force`)
    process.exit(2)
  }
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'index.html'), renderWeeklyIndex(report), 'utf8')
  for (const s of sections) writeFileSync(join(outDir, s.pageFile), renderWeeklySection(report, s), 'utf8')

  writeFileSync(join(outDir, 'items.json'), JSON.stringify({
    edition: 'weekly',
    issueNo: report.issueNo,
    generatedAt: report.generatedAt,
    windowHours: hours,
    windowLabel: report.windowLabel,
    counts,
    sections: sections.map((s) => ({
      id: s.id, name: s.name, pageFile: s.pageFile,
      items: s.items.map((it) => ({
        id: it.id,
        title: it.title,
        zhTitle: it.zhTitle ?? null,
        sourceId: it.sourceId,
        sourceName: it.sourceName,
        lang: it.lang,
        url: it.url,
        publishedAt: it.publishedAt,
        also: it.also ?? [],
        fallback: it.fallback ?? null,
        // 数字对账的原文：门禁拿它重算，不信 weekly 里自带的任何文本
        material: `${it.title} ${it.summary ?? ''}`.slice(0, 600),
      })),
    })),
    filtered,
    sources: report.sources,
    weekly: {
      lead: weekly.lead,
      briefs: weekly.briefs ?? [],
      trends: weekly.trends ?? [],
      numbers: weekly.numbers ?? [],
      sections: weekly.sections ?? {},
      dropped: weekly.dropped ?? [],
      stats,
    },
  }, null, 2), 'utf8')

  // ── 门禁 ──
  const gate = checkWeekly(outDir)
  for (const line of gate.lines) console.log(line)
  if (!gate.ok) {
    console.error(`[周报] 门禁未过（${gate.failed}/${gate.total} 项）`)
    process.exit(1)
  }
  console.log(`[周报] 完成 → ${outDir}`)
  console.log(`[周报] 头版 + ${sections.length} 个栏目版（成稿 ${counts.stories} 条 / 收录 ${counts.items} 条）`)
  return { ok: true }
}

/** 期号可用 --issue 覆盖（装配层不解析参数，由 build_daily 传环境）。 */
function argIssue() {
  const i = process.argv.indexOf('--issue')
  return i >= 0 ? process.argv[i + 1] : null
}

/** ISO 周号（周一起算，与 build_daily 的口径一致）。 */
function isoWeek(now) {
  const d = new Date(now)
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const day = t.getDay() || 7
  t.setDate(t.getDate() + 4 - day)
  const yearStart = new Date(t.getFullYear(), 0, 1)
  return Math.ceil(((t - yearStart) / 86400_000 + 1) / 7)
}
