// build_daily.mjs —— 一条命令跑完：抓取 → 分栏 → 改写 → 出报
//
//   node tools/ai-daily/build_daily.mjs [--hours 36] [--out <dir>] [--no-llm] [--issue 7]
//                                     [--edition weekly]
//
// **默认落位**：`usine/examples/ai-daily/<日期>/`（周报版是 `examples/ai-weekly/<日期>/`；
// 内容产物，不入库——根 .gitignore 的 `examples/` 兜底）。**项目根不是仓库根**：
// 输出目录由 --out 给，默认相对 `usine/` 解析。
//
// **任一门禁红即非零退出**（纪律：验收看退出码）。门禁跑在 check_daily.mjs。
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { SOURCES, SECTIONS, SOURCE_BY_ID, sectionById } from './sources.mjs'
import { fetchAll } from './fetch.mjs'
import { classify, clusterItems, groupBySection, scoreCluster } from './classify.mjs'
import { filterRelevant } from './relevance.mjs'
import { curate, gatewayConfig } from './curate.mjs'
import { renderIndex, renderSection, fmtDate, clip } from './render.mjs'
import { displaySummary } from './content.mjs'
import { checkDaily } from './check_daily.mjs'

const here = dirname(fileURLToPath(import.meta.url))
// <repo>/usine/skills/ai-daily/scripts/build_daily.mjs → 往上 3 级是 usine 根
const USINE = resolve(here, '..', '..', '..')

/**
 * 本脚本的旗标**字面量清单**。
 *
 * **为什么要显式列出来**：`arg('hours')` 这种写法把旗标名藏在拼接里，
 * 门禁（@feuille/gate 的 plugin-parity）扫的是「源码里出现的 '--xxx' 字面量」——
 * 拼接出来的名字它看不见，于是**说明书里写了真能传的旗标，门禁却判成幻觉旗标**。
 *
 * 这个清单同时是**旗标的唯一事实源**：`arg()` 从这里取值，不在别处硬写名字。
 */
export const FLAGS = {
  hours: '--hours',
  out: '--out',
  issue: '--issue',
  'rewrite-quota': '--rewrite-quota',
  'no-llm': '--no-llm',
  force: '--force',
  edition: '--edition',
  lead: '--lead',
}

/** 取旗标值：读 `--name value` 形式。 */
function arg(name, dflt) {
  const i = process.argv.indexOf(FLAGS[name] ?? '--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}
/** 布尔旗标：出现即真。 */
const has = (name) => process.argv.includes(FLAGS[name] ?? '--' + name)

// 版别：`daily`（默认）或 `weekly`。**同一套产线、同一套门禁**，差别只有
// 报头称呼（AI 日报 / AI 周报）、数字卡与头条徽标的时间尺度，以及默认落位目录。
// 时间窗不跟着版别自动切换——周报要显式传 `--hours 168`，因为「一周」到底从
// 哪一刻算起是编辑决定，不该由脚本猜。
const EDITION = String(arg('edition', 'daily')).toLowerCase()
if (!['daily', 'weekly'].includes(EDITION)) {
  console.error(`[ai-daily] 未知版别：${EDITION}（只认 daily / weekly）`)
  process.exit(2)
}

// 时间窗默认 **48 小时**（两天）。36 小时在实测里太紧：
// MarkTechPost 的上一篇正好落在 30 小时前、arXiv 因为公布延迟整整落在窗外，
// 一天一篇的源会周期性地被整源漏掉。
// 各源可单独覆盖（source.windowHours），只为**日期系统性滞后**的源开宽窗
// （arXiv 公布延迟、HF 论文按发表日收录），不给低频源开——那是另一回事。
const HOURS = Number(arg('hours', '48'))
const NO_LLM = has('no-llm')
const ISSUE = Number(arg('issue', '0'))
const FORCE = has('force')

async function main() {
  const now = Date.now()
  const dateLabel = fmtDate(now, { year: 'numeric', month: '2-digit', day: '2-digit' })
  const outDir = resolve(USINE, arg('out', join('examples', EDITION === 'weekly' ? 'ai-weekly' : 'ai-daily', dateLabel)))

  console.log(`[ai-daily] 抓取中（窗口 ${HOURS}h）…`)
  const { items, sourceReports, since } = await fetchAll(SOURCES, { windowHours: HOURS, now })

  const okCount = sourceReports.filter((s) => s.ok).length
  console.log(`[ai-daily] 信源 ${okCount}/${sourceReports.length} 家可达，取回 ${items.length} 条`)

  // ── 相关性闸 ──
  // 泛科技源（雷峰网 / InfoQ / HN 首页 / MIT TR…）今天可能送来的是车展、电池、
  // 基因、谜题日历——这些不是 AI 日报该收的。泛源必须命中 AI 词表才收，
  // AI 专源只过滤明确的垃圾（路由别名、SEO 农场仓库）。
  // 过滤掉的条目**留痕**（进台账、印在信源台账旁），不静默丢弃。
  const { kept, filtered } = filterRelevant(items, SOURCE_BY_ID)
  console.log(`[ai-daily] 相关性闸：收录 ${kept.length} 条，过滤 ${filtered.length} 条（与 AI 无关或垃圾）`)

  // ── 分栏 + 聚类去重 ──
  const classified = kept.map((it) => ({
    ...it,
    section: classify(it.title, it.summary, it.section),
  }))
  const { clusters, dropped } = clusterItems(classified)
  console.log(`[ai-daily] 跨源合并 ${dropped} 条 → ${clusters.length} 条独立条目`)

  const clustered = clusters.map((c) => ({
    ...c,
    sectionName: sectionById(c.section)?.name ?? '工具应用',
  }))

  // ── 周报分叉 ──
  //
  // 日报与周报共用前半段（抓取 / 相关性闸 / 跨源合并），从「成稿」开始分叉：
  // 日报是条目流（一条一句话），周报是归纳（主线 / 头条 / 要闻 / 脉络 / 数字）。
  // 周报的整套逻辑在 build_weekly.mjs，这里只把已抓好的原料交过去。
  if (EDITION === 'weekly') {
    const { buildWeeklyIssue } = await import('./build_weekly.mjs')
    await buildWeeklyIssue({
      clusters: clustered,
      filtered,
      sourceReports,
      kept,
      now,
      hours: HOURS,
      since,
      outDir,
      force: FORCE,
      leadUrl: arg('lead', null),
    })
    return
  }

  // ── LLM 改写（可选；网关不可用时退英文原题，不报错）──
  // 改写配额**按栏目分配**：每个栏目各取前 N 条，而不是全局截前 N 条。
  // 全局截断等于按抓取顺序截——顺序是信源注册表的顺序，不是重要性顺序，
  // 结果是「基建」这类靠后的栏目可能一条都没被改写。
  //
  // ⚠️ 送进改写层的必须是 **clusters**（已去重），不是 classified：
  // 把未去重的 classified 传下去会让同一篇文章在台账里出现两次
  // （实测 2026-12-01：OpenAI 同一篇被 News 与 Blog 两家收录，同一 URL 两条主条目），
  // 门禁的「条目不跨页重复」当场变红。
  const grouped0 = groupBySection(clustered)
  // 改写配额**按栏目分配**：每个栏目各取前 N 条，而不是全局截前 N 条。
  // 全局截断等于按抓取顺序截——顺序是信源注册表的顺序，不是重要性顺序，
  // 结果是「基建」这类靠后的栏目可能一条都没被改写。
  //
  // **默认 99 = 尽量全改写**（实测 2026-12-01：过滤后约 80 条、7 批，
  // 用 fuyao-coding 每批约 4s，整轮不到一分钟）。
  // 为什么必须全改写：**中文源的 description 是整篇正文**——
  // 只改写前 8 条，剩下几十条会把全文贴进详情页（实测 p04 详情页高 15742px，
  // 一半篇幅是雷峰网的整车全文）。改写就是「压缩」，中文条目更需要它。
  const rewriteQuota = Number(arg('rewrite-quota', '99'))
  const targets = []
  for (const sec of SECTIONS) {
    const list = grouped0.get(sec.id) ?? []
    targets.push(...list.slice(0, rewriteQuota))
  }
  // ── 头条指定（编辑口）──
  //
  // `--lead <原文链接>` 把头条钉在指定条目上。**周报尤其需要这一手**：
  // 一周里哪件事最重要是编辑判断，脚本的打分只有「覆盖家数 × 信源权重 × 新鲜度」
  // 三个输入——它算得出「哪条被转得最多」，算不出「哪条是这周的大事」。
  // 实测 2026-12-05 周报首跑：自动头条落在一条社区上传的无审查微调模型上
  // （下载数、点赞数），而同一周的开源模型发布反而排在后面。
  //
  // 指定的链接不在本期条目里就**退出 2**，不静默退回自动打分——
  // 编辑以为钉住了、实际没钉住，比报错更坏。
  const LEAD_URL = arg('lead', null)
  let leadId = null
  if (LEAD_URL) {
    const hit = clustered.find((c) =>
      c.url === LEAD_URL || (c.also ?? []).some((a) => a.url === LEAD_URL))
    if (!hit) {
      console.error(`[ai-daily] --lead 指定的链接不在本期条目里：${LEAD_URL}\n            先在 items.json / 信源台账里核对链接，再重跑。`)
      process.exit(2)
    }
    leadId = hit.id
    console.log(`[ai-daily] 头条已指定：${hit.title}`)
  }

  // 头条候选 = 全量按打分最高者（与后面落盘的 head 一致，改写和导语对得上）
  const leadCandidate = leadId
    ? clustered.find((c) => c.id === leadId)
    : [...clustered].sort((a, b) => scoreCluster(b, { now }) - scoreCluster(a, { now }))[0] ?? null

  const cfg = gatewayConfig()
  let curated = { items: clustered, usedGateway: false, reason: 'skipped' }
  if (!NO_LLM && cfg.available) {
    console.log(`[ai-daily] LLM 改写中（${cfg.model}，${targets.length} 条 / 每栏前 ${rewriteQuota}）…`)
    curated = await curate(clustered, {
      cfg, now,
      targets,
      leadId: leadCandidate?.id,
      onProgress: (done, total) => process.stdout.write(`\r[ai-daily]   改写 ${done}/${total} 批`),
    })
    process.stdout.write('\n')
    const g = curated
    console.log(`[ai-daily] 改写完成：${g.okBatches}/${g.totalBatches} 批成功${g.failedBatches ? `，${g.failedBatches} 批失败（${g.reason ?? '原因未记录'}）` : ''}`)
    if (g.failedBatches) {
      console.log(`[ai-daily] 失败批次的条目保留原文标题并在页面上标注「未改写」，不编内容。`)
    }
  } else {
    console.log(`[ai-daily] 跳过 LLM 改写（${NO_LLM ? '--no-llm' : '网关不可用'}）`)
  }

  const enriched = curated.items.map((c) => ({
    ...c,
    sectionName: sectionById(c.section)?.name ?? '工具应用',
  }))

  // ── 分版 ──
  const grouped = groupBySection(enriched)
  const sections = SECTIONS.map((s, i) => ({
    ...s,
    pageNo: String(i + 2).padStart(2, '0'),
    pageFile: `p${String(i + 2).padStart(2, '0')}-${s.id}.html`,
    items: grouped.get(s.id) ?? [],
  }))

  // ── 头条 ──
  const allItems = sections.flatMap((s) => s.items)
  // 指定的头条按 id 在**改写后的**条目里重新取（改写结果落在新对象上，
  // 早先那个 clustered 对象没有 zhTitle / summaryZh——直接拿它当头条，
  // 头版会印出英文原题，而详情页里却是中文）。
  const lead = (leadId ? allItems.find((it) => it.id === leadId) : null)
    ?? [...allItems].sort((a, b) => scoreCluster(b, { now }) - scoreCluster(a, { now }))[0] ?? null

  const crossSource = allItems.filter((c) => (c.also?.length ?? 0) > 0).length
  // 每源的「抓取数」与「收录数」要分开摆：HN 首页抓到 25 条、相关性闸后只收 8 条，
  // 台账只写抓取数，读者会以为另外 17 条丢了。
  const keptBySource = new Map()
  for (const it of kept) keptBySource.set(it.sourceId, (keptBySource.get(it.sourceId) ?? 0) + 1)
  const counts = {
    items: allItems.length,
    sourcesOk: okCount,
    sourcesTotal: sourceReports.length,
    sourcesFailed: sourceReports.length - okCount,
    crossSource,
    filtered: filtered.length,
  }

  const issueNo = ISSUE || Number(arg('issue', '0'))
    || (EDITION === 'weekly' ? isoWeek(now) : issueFromDate(now))
  const report = {
    edition: EDITION,
    issueNo,
    generatedAt: new Date(now).toISOString(),
    nowMs: now,
    since,
    windowHours: HOURS,
    windowLabel: `${fmtDate(since, { month: '2-digit', day: '2-digit' })} — ${fmtDate(now, { month: '2-digit', day: '2-digit' })}`,
    tzLabel: 'UTC+8',
    counts,
    sections,
    pageCount: sections.length + 1,
    pageOf: new Map(sections.map((s) => [s.id, s.pageNo])),
    lead,
    sources: sourceReports.map((s) => ({
      ...s,
      sectionName: sectionById(s.section)?.name ?? '',
      kept: keptBySource.get(s.id) ?? 0,
    })),
  }

  // ── 落盘 ──
  if (existsSync(outDir) && !FORCE) {
    console.error(`[ai-daily] 输出目录已存在：${outDir}\n            要覆盖请加 --force（或先删掉它）`)
    process.exit(2)
  }
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })

  writeFileSync(join(outDir, 'index.html'), renderIndex(report), 'utf8')
  for (const s of sections) {
    writeFileSync(join(outDir, s.pageFile), renderSection(report, s), 'utf8')
  }
  // 机读台账：每条条目的来源与链接，供下游核对与二次加工
  writeFileSync(join(outDir, 'items.json'), JSON.stringify({
    issueNo: report.issueNo,
    generatedAt: report.generatedAt,
    windowHours: HOURS,
    counts,
    sections: sections.map((s) => ({
      id: s.id, name: s.name, pageFile: s.pageFile,
      items: s.items.map((it) => ({
        title: it.title, zhTitle: it.zhTitle ?? null,
        // 台账里的摘要 = **页面上那一段**（同一个 displaySummary + 同一个 clip）——
        // 台账说一套、页面显示另一套，下游加工就会对不上。
        // **必须走 displaySummary**：否则台账里会留着被渲染层拒掉的容器句，
        // 下游按台账加工时又把「内容为 XXX 相关分享」当摘要用了。
        summary: clip(displaySummary(it), it.lang),
        url: it.url, sourceId: it.sourceId, sourceName: it.sourceName, lang: it.lang,
        meta: it.meta ?? {},
        publishedAt: it.publishedAt, also: it.also ?? [], fallback: it.fallback ?? null,
      })),
    })),
    // 被相关性闸挡掉的条目**留痕**：读者能看出「过滤了多少、为什么」，
    // 而不是以为「今天没有这类新闻」。静默丢弃是把「我们判它不相关」
    // 说成「它不存在」。
    filtered,
    sources: report.sources,
  }, null, 2), 'utf8')

  // ── 门禁 ──
  const report2 = checkDaily(outDir, report)
  for (const line of report2.lines) console.log(line)
  if (!report2.ok) {
    console.error(`[ai-daily] 门禁未过（${report2.failed}/${report2.total} 项）`)
    process.exit(1)
  }
  console.log(`[ai-daily] 完成 → ${outDir}`)
  console.log(`[ai-daily] 头版 index.html + ${sections.length} 个详情页`)
}

/** 期号：按年内第几天（1 月 1 日 = 第 1 期），同日重跑号不变。 */
function issueFromDate(now) {
  const d = new Date(now)
  const start = new Date(d.getFullYear(), 0, 0)
  return Math.floor((d - start) / 86400_000)
}

/**
 * ISO 周号（周一起算，第 1 周是含 1 月 4 日的那一周）。
 *
 * 周报的期号不能沿用日报的「年内第几天」——12 月 5 日出周报会印成「第 339 期」，
 * 那是天数不是期数。用周号，「第 49 期」与「本周是年内第 49 周」对得上。
 */
function isoWeek(now) {
  const d = new Date(now)
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const day = t.getDay() || 7
  t.setDate(t.getDate() + 4 - day)
  const yearStart = new Date(t.getFullYear(), 0, 1)
  return Math.ceil(((t - yearStart) / 86400_000 + 1) / 7)
}

main().catch((e) => {
  console.error('[ai-daily] 失败：', e?.stack ?? e)
  process.exit(1)
})
