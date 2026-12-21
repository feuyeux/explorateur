// build_news.mjs —— 一条命令跑完：抓取 → 24h 窗 → 聚簇 → 改写 → 音频 → 渲染 → 门禁
//
//   node --import tsx skills/objective-news/scripts/build_news.mjs [--out <dir>]
//        [--hours 24] [--langs en,de] [--rewrite-quota 10] [--no-llm] [--no-audio]
//        [--max-audio 5] [--force]
//
// **默认落位**：examples/objective-news/<YYYY-MM-DD>/（内容产物不入库，根 .gitignore
// 的 examples/ 兜底）。输出目录已存在且没给 --force → 退出 2，拒绝覆盖。
// **任一门禁红即非零退出**（验收看退出码）；门禁跑在 check_news.mjs。
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { SOURCES, LANGUAGES, LANGUAGE_ORDER, STANCE_LABEL, languageEditions } from './sources.mjs'
import { fetchAll } from './fetch.mjs'
import { clusterItems, scoreCluster } from './cluster.mjs'
import { curate, gatewayConfig } from './curate.mjs'
import { renderIndex, renderEdition, dateLabel } from './render.mjs'
import { checkNews } from './check_news.mjs'
import { generateAudio } from './gen_audio.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..', '..', '..')

/** 旗标字面量清单（唯一事实源）。 */
export const FLAGS = {
  hours: '--hours',
  out: '--out',
  langs: '--langs',
  'rewrite-quota': '--rewrite-quota',
  'no-llm': '--no-llm',
  'no-audio': '--no-audio',
  'max-audio': '--max-audio',
  force: '--force',
}

function arg(name, dflt) {
  const i = process.argv.indexOf(FLAGS[name] ?? '--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}
const has = (name) => process.argv.includes(FLAGS[name] ?? '--' + name)

/**
 * 每语种选稿：每国按打分取前 perCountry 条，再合并按打分取前 total 条。
 * 这样小国不被大国刷屏，同时总条数可控（编辑配额）。
 */
export function selectItems(clusters, langId, { now, perCountry = 3, total = 10 } = {}) {
  const own = clusters.filter((c) => c.langId === langId)
  const countries = languageEditions().find((e) => e.lang === langId)?.countries ?? []
  const picked = []
  for (const co of countries) {
    const list = own.filter((c) => c.cc === co.cc).sort((a, b) => scoreCluster(b, { now }) - scoreCluster(a, { now }))
    picked.push(...list.slice(0, perCountry))
  }
  return picked.sort((a, b) => scoreCluster(b, { now }) - scoreCluster(a, { now })).slice(0, total)
}

async function main() {
  const now = Date.now()
  const HOURS = Number(arg('hours', '24'))
  const NO_LLM = has('no-llm')
  const NO_AUDIO = has('no-audio')
  const FORCE = has('force')
  const langArg = arg('langs', null)
  const langIds = langArg ? langArg.split(',').map((s) => s.trim()).filter(Boolean) : LANGUAGE_ORDER
  const badLangs = langIds.filter((l) => !LANGUAGE_ORDER.includes(l))
  if (badLangs.length || langIds.length === 0) {
    console.error(`[objective-news] 未知语种：${badLangs.join(',')}（可用：${LANGUAGE_ORDER.join(',')}）`)
    process.exit(2)
  }
  const outDir = resolve(ROOT, arg('out', join('examples', 'objective-news', dateLabel(now))))
  if (existsSync(outDir) && !FORCE) {
    console.error(`[objective-news] 输出目录已存在：${outDir}\n            要覆盖请加 --force（或先删掉它）`)
    process.exit(2)
  }

  const totalQuota = Number(arg('rewrite-quota', '10'))
  const maxAudio = Number(arg('max-audio', '5'))
  console.log(`[objective-news] 抓取中（窗口 ${HOURS}h，语种 ${langIds.length} 个）…`)
  const sources = SOURCES.filter((s) => langIds.includes(s.lang))
  const { items, sourceReports, since } = await fetchAll(sources, { windowHours: HOURS, now })
  const okCount = sourceReports.filter((s) => s.ok).length
  console.log(`[objective-news] 信源 ${okCount}/${sourceReports.length} 家可达，窗口内 ${items.length} 条`)

  const { clusters, dropped } = clusterItems(items)
  console.log(`[objective-news] 跨源合并 ${dropped} 条 → ${clusters.length} 条独立条目`)

  // 每语种选稿（编辑配额）
  const selected = []
  for (const langId of langIds) {
    selected.push(...selectItems(clusters, langId, { now, total: totalQuota }))
  }
  console.log(`[objective-news] 选稿 ${selected.length} 条（每语种 ≤${totalQuota}）`)

  // LLM 改写（可选；网关不可用 → 优雅降级：只显示原文标题）
  const cfg = gatewayConfig()
  let curated = { items: selected, usedGateway: false, reason: 'skipped' }
  if (!NO_LLM && cfg.available) {
    console.log(`[objective-news] LLM 改写中（${cfg.model}，${selected.length} 条）…`)
    curated = await curate(selected, {
      cfg,
      onProgress: (done, total) => process.stdout.write(`\r[objective-news]   改写 ${done}/${total} 批`),
    })
    process.stdout.write('\n')
    console.log(`[objective-news] 改写完成：${curated.okBatches}/${curated.totalBatches} 批成功${curated.failedBatches ? `，${curated.failedBatches} 批失败（${curated.reason ?? '原因未记录'}）` : ''}`)
  } else {
    console.log(`[objective-news] 跳过 LLM 改写（${NO_LLM ? '--no-llm' : '网关不可用'}）`)
  }

  const byLang = new Map()
  for (const it of curated.items) {
    if (!byLang.has(it.langId)) byLang.set(it.langId, [])
    byLang.get(it.langId).push(it)
  }

  const editions = languageEditions().filter((e) => langIds.includes(e.lang)).map((ed) => {
    const ownSources = sourceReports.filter((s) => s.lang === ed.lang)
    const ownItems = byLang.get(ed.lang) ?? []
    const countries = ed.countries.map((co) => {
      const items = ownItems.filter((it) => it.cc === co.cc).map((it) => ({
        title: it.title,
        summaryNative: it.summaryNative ?? null,
        summaryZh: it.summaryZh ?? null,
        url: it.url,
        sourceId: it.sourceId,
        sourceName: it.sourceName,
        stance: it.stance,
        via: it.via ?? 'rss',
        langId: it.langId,
        cc: it.cc,
        publishedAt: it.publishedAt,
        also: it.also ?? [],
        fallback: it.fallback ?? null,
      }))
      return { cc: co.cc, name: co.name, sourceCount: co.sources.length, items }
    })
    const itemCount = countries.reduce((n, c) => n + c.items.length, 0)
    return {
      lang: ed.lang,
      langId: ed.lang,
      locale: ed.locale,
      label: '',
      nativeName: ed.nativeName,
      pageFile: `news-${ed.locale}.html`,
      audio: NO_AUDIO
        ? { ok: false, file: `audio/${ed.locale}.mp3`, duration: null, error: '--no-audio' }
        : { ok: false, file: `audio/${ed.locale}.mp3`, duration: null, error: '未生成' },
      counts: {
        items: itemCount,
        sourcesOk: ownSources.filter((s) => s.ok).length,
        sourcesTotal: ownSources.length,
      },
      countries,
      sources: ownSources,
    }
  })

  const itemTotal = editions.reduce((n, e) => n + e.counts.items, 0)
  const ledger = {
    date: dateLabel(now),
    generatedAt: new Date(now).toISOString(),
    nowMs: now,
    since,
    windowHours: HOURS,
    counts: {
      languages: editions.length,
      items: itemTotal,
      sourcesOk: sourceReports.filter((s) => s.ok).length,
      sourcesTotal: sourceReports.length,
      sourcesFailed: sourceReports.length - okCount,
      audioOk: 0,
      audioFailed: editions.length,
    },
    editions,
  }

  // ── 落盘 ──
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'items.json'), JSON.stringify(ledger, null, 2), 'utf8')

  // ── 音频（内嵌网页）──
  if (!NO_AUDIO) {
    console.log('[objective-news] 生成各语种头条旁白（core.tts）…')
    await generateAudio(outDir, { max: maxAudio, langs: langIds })
  }
  const finalLedger = JSON.parse(readFileSync(join(outDir, 'items.json'), 'utf8'))

  // ── 渲染页面 ──
  writeFileSync(join(outDir, 'index.html'), renderIndex(finalLedger), 'utf8')
  for (const ed of finalLedger.editions) {
    writeFileSync(join(outDir, ed.pageFile), renderEdition(finalLedger, ed), 'utf8')
  }

  // ── 门禁 ──
  const res = checkNews(outDir)
  for (const line of res.lines) console.log(line)
  if (!res.ok) {
    console.error(`[objective-news] 门禁未过（${res.failed}/${res.total} 项）`)
    process.exit(1)
  }
  console.log(`[objective-news] 完成 → ${outDir}`)
  console.log(`[objective-news] 总览 index.html + ${finalLedger.editions.length} 个语种页 + ${finalLedger.counts.audioOk}/${finalLedger.editions.length} 个音频`)
}

function isMainModule() {
  const entry = process.argv[1]
  if (!entry) return false
  try { return pathToFileURL(resolve(entry)).href === import.meta.url } catch { return false }
}
const isMain = isMainModule()
if (isMain) {
  main().catch((e) => {
    console.error('[objective-news] 失败：', e?.stack ?? e)
    process.exit(1)
  })
}

export { STANCE_LABEL, LANGUAGES }
