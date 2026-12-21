// check_news.mjs —— 出报门禁 + 反向验证（selftest）
//
// 纪律 1：好数据放行是第一条断言。checkNews() 判定一律读盘上的产物；
// selftest() 先合成一棵好树过门禁，再逐个凿洞，每个洞都必须被抓。
//
// 判定项见文件末尾 RULES 注释；每条检查返回 { ok, name, detail }。
import { existsSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'

import { decodeEntities } from '../../../packages/core/src/feed.ts'
import { renderIndex, renderEdition, dateLabel, esc } from './render.mjs'
import { degenerate, metaPerspective, displaySummaries } from './objectivity.mjs'
import { STANCE_LABEL } from './sources.mjs'

const PLACEHOLDERS = ['待补', 'TODO', 'FIXME', 'Lorem ipsum', 'undefined', 'NaN', '[object Object]']
const RTL_LOCALES = new Set(['ar-SA', 'he-IL'])

function linksOf(html) {
  const out = []
  const re = /href="([^"]+)"/g
  let m
  while ((m = re.exec(html)) !== null) out.push(decodeEntities(m[1]))
  return out
}

function allLedgerItems(ledger) {
  const out = []
  for (const ed of ledger.editions ?? []) {
    for (const co of ed.countries ?? []) {
      for (const it of co.items ?? []) out.push({ ed, co, it })
    }
  }
  return out
}

export function checkNews(outDir, report = null) {
  const rows = []
  const add = (ok, name, detail) => rows.push({ ok: Boolean(ok), name, detail })

  // ── 1. 台账在位可解析 ──
  const ledgerPath = join(outDir, 'items.json')
  if (!existsSync(ledgerPath)) {
    add(false, '台账存在', 'items.json 缺失——缺输入 = 判死')
    return finish(rows)
  }
  let ledger
  try {
    ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  } catch (e) {
    add(false, '台账可解析', `items.json 解析失败：${e?.message ?? e}`)
    return finish(rows)
  }
  add(true, '台账可解析', 'items.json 解析通过')

  const editions = ledger.editions ?? []
  const entries = allLedgerItems(ledger)

  // ── 2. 需要的字段与页面齐全 ──
  const missingPages = []
  if (!existsSync(join(outDir, 'index.html'))) missingPages.push('index.html')
  for (const ed of editions) if (!existsSync(join(outDir, ed.pageFile))) missingPages.push(ed.pageFile)
  add(missingPages.length === 0, '页面齐全', missingPages.length ? `缺失：${missingPages.join(', ')}` : `${editions.length + 1} 个页面在位`)

  const indexHtml = existsSync(join(outDir, 'index.html')) ? readFileSync(join(outDir, 'index.html'), 'utf8') : ''
  const pageHtml = new Map()
  for (const ed of editions) {
    const p = join(outDir, ed.pageFile)
    if (existsSync(p)) pageHtml.set(ed.pageFile, readFileSync(p, 'utf8'))
  }

  // ── 3. 总览导航链到每个语种页 ──
  const unlinked = editions.filter((ed) => !indexHtml.includes(`href="${ed.pageFile}"`)).map((ed) => ed.pageFile)
  add(unlinked.length === 0 && editions.length > 0, '总览索引每个语种页', unlinked.length ? `漏链：${unlinked.join(', ')}` : `${editions.length} 个语种页全部被索引`)

  // ── 4. 每条条目恰好落在自己语种页一次（不漏不重）──
  const badPlacement = []
  for (const ed of editions) {
    const html = pageHtml.get(ed.pageFile) ?? ''
    const ownUrls = new Set(ed.countries.flatMap((c) => (c.items ?? []).map((i) => i.url)))
    const marked = [...html.matchAll(/data-url="([^"]*)"/g)].map((m) => decodeEntities(m[1]))
    const counts = new Map()
    for (const u of marked) counts.set(u, (counts.get(u) ?? 0) + 1)
    for (const u of ownUrls) if ((counts.get(u) ?? 0) !== 1) badPlacement.push(`${ed.pageFile} 条目出现 ${counts.get(u) ?? 0} 次：${u.slice(0, 50)}`)
    for (const u of counts.keys()) if (!ownUrls.has(u)) badPlacement.push(`${ed.pageFile} 有台账外条目：${String(u).slice(0, 50)}`)
    if (marked.length !== ownUrls.size) badPlacement.push(`${ed.pageFile} 标记条目数 ${marked.length} ≠ 台账 ${ownUrls.size}`)
  }
  add(badPlacement.length === 0, '条目恰好落在一页一次', badPlacement.length ? badPlacement.slice(0, 3).join('；') : `${entries.length} 条各就各位`)

  // ── 5. 页面上每个外链都在台账里 ──
  const ledgerUrls = new Set(entries.flatMap(({ it }) => [it.url, ...(it.also ?? []).map((a) => a.url)]))
  const strayLinks = []
  for (const ed of editions) {
    const html = pageHtml.get(ed.pageFile) ?? ''
    for (const href of linksOf(html)) {
      if (href === 'index.html') continue
      if (href === ed.pageFile) continue
      if (href.startsWith('audio/')) continue
      if (!ledgerUrls.has(href)) strayLinks.push(`${ed.pageFile}: ${href.slice(0, 60)}`)
    }
  }
  for (const href of linksOf(indexHtml)) {
    if (/^news-.*\.html$/.test(href)) continue
    if (href.endsWith('index.html')) continue
    if (!ledgerUrls.has(href)) strayLinks.push(`index.html: ${href.slice(0, 60)}`)
  }
  add(strayLinks.length === 0, '页面外链全部在台账', strayLinks.length ? strayLinks.slice(0, 3).join('；') : '无台账外链接')

  // ── 6. 数字与台账一致 ──
  const countMismatch = []
  const realItems = entries.length
  if (ledger.counts?.items !== realItems) countMismatch.push(`counts.items ${ledger.counts?.items} ≠ ${realItems}`)
  if (!indexHtml.includes(`共 ${realItems} 条`)) countMismatch.push('总览页未印真实条数')
  for (const ed of editions) {
    const n = ed.countries.flatMap((c) => c.items ?? []).length
    if (ed.counts?.items !== n) countMismatch.push(`${ed.locale} counts.items ${ed.counts?.items} ≠ ${n}`)
    const html = pageHtml.get(ed.pageFile) ?? ''
    if (!html.includes(`本期收录 ${n} 条`)) countMismatch.push(`${ed.pageFile} 未印真实条数`)
  }
  add(countMismatch.length === 0, '计数与台账一致', countMismatch.length ? countMismatch.slice(0, 3).join('；') : '数字卡与页面计数全部对账')

  // ── 7. 全站无占位文本 ──
  const holes = []
  const scan = (name, text) => { for (const ph of PLACEHOLDERS) if (text.includes(ph)) holes.push(`${name}: ${ph}`) }
  scan('items.json', readFileSync(ledgerPath, 'utf8'))
  scan('index.html', indexHtml)
  for (const [f, html] of pageHtml) scan(f, html)
  add(holes.length === 0, '全站无占位文本', holes.length ? holes.slice(0, 3).join('；') : '无占位文本')

  // ── 8. 失败信源显示「失败」且 count=null ──
  const failIssues = []
  for (const ed of editions) {
    const html = pageHtml.get(ed.pageFile) ?? ''
    for (const s of ed.sources ?? []) {
      if (s.ok) {
        if (typeof s.count !== 'number' || s.count < 0) failIssues.push(`${ed.locale}/${s.name} ok 但 count=${s.count}`)
      } else {
        if (s.count !== null) failIssues.push(`${ed.locale}/${s.name} 失败但 count=${JSON.stringify(s.count)}（失败是 null 不是 0）`)
        if (!html.includes('失败（')) failIssues.push(`${ed.pageFile} 未显示失败信源`)
      }
    }
  }
  add(failIssues.length === 0, '失败信源显示为失败且计数 null', failIssues.length ? failIssues.slice(0, 3).join('；') : '失败/成功信源台账口径正确')

  // ── 9. 摘要长度上限 & 10. 摘要口径（非退化、非信源视角）──
  const lenIssues = []
  const toneIssues = []
  for (const { it } of entries) {
    if (it.summaryNative != null && String(it.summaryNative).length > 200) lenIssues.push(`native>200: ${it.title.slice(0, 30)}`)
    if (it.summaryZh != null && String(it.summaryZh).length > 80) lenIssues.push(`zh>80: ${it.title.slice(0, 30)}`)
    const shown = displaySummaries(it)
    if (it.summaryNative && shown.native !== it.summaryNative) toneIssues.push(`native 不合格仍上版：${it.title.slice(0, 24)}`)
    if (it.summaryZh && shown.zh !== it.summaryZh) toneIssues.push(`zh 不合格仍上版：${it.title.slice(0, 24)}`)
    for (const v of [it.summaryNative, it.summaryZh]) {
      if (v && (degenerate(v) || metaPerspective(v).hit)) toneIssues.push(`摘要口径：${it.title.slice(0, 24)}`)
    }
  }
  add(lenIssues.length === 0, '摘要在长度上限内', lenIssues.length ? lenIssues.slice(0, 3).join('；') : 'native ≤200 / zh ≤80')
  add(toneIssues.length === 0, '摘要只述事实（非退化/非信源视角）', toneIssues.length ? toneIssues.slice(0, 3).join('；') : '全部摘要通过确定性口径闸')

  // ── 11. 无 HTML 源码残留 ──
  const htmlResidue = []
  for (const { it } of entries) {
    for (const f of ['title', 'summaryNative', 'summaryZh']) {
      if (/<\/?[a-z][^>]*>/i.test(String(it[f] ?? ''))) htmlResidue.push(`${f}: ${String(it[f]).slice(0, 40)}`)
    }
  }
  add(htmlResidue.length === 0, '条目文本无 HTML 源码残留', htmlResidue.length ? htmlResidue.slice(0, 3).join('；') : '无 <tag> 残留')

  // ── 12. 所有条目在 24 小时窗内 ──
  const sinceMs = Date.parse(ledger.since)
  const nowMs = Date.parse(ledger.generatedAt)
  const outWindow = []
  for (const { it } of entries) {
    if (!it.publishedAt) { outWindow.push(`无时间戳：${it.title.slice(0, 30)}`); continue }
    const ts = Date.parse(it.publishedAt)
    if (Number.isNaN(ts) || ts < sinceMs || ts > nowMs + 3600_000) outWindow.push(`${it.publishedAt}：${it.title.slice(0, 30)}`)
  }
  add(outWindow.length === 0 && ledger.windowHours === 24, '24 小时时间窗', outWindow.length ? outWindow.slice(0, 3).join('；') : `窗 ${ledger.since} — ${ledger.generatedAt}`)

  // ── 13. 语言方向 RTL/LTR ──
  const dirIssues = []
  for (const ed of editions) {
    const html = pageHtml.get(ed.pageFile) ?? ''
    const want = RTL_LOCALES.has(ed.locale) ? 'rtl' : 'ltr'
    if (!new RegExp(`<html[^>]*dir="${want}"`).test(html)) dirIssues.push(`${ed.pageFile} 需 dir=${want}`)
  }
  add(dirIssues.length === 0, 'RTL/LTR 方向正确', dirIssues.length ? dirIssues.join('；') : 'ar/he 为 rtl，其余 ltr')

  // ── 14. 音频与页面一致 ──
  const audioIssues = []
  for (const ed of editions) {
    const html = pageHtml.get(ed.pageFile) ?? ''
    const mp3 = join(outDir, ed.audio?.file ?? '')
    if (ed.audio?.ok) {
      if (!existsSync(mp3) || statSync(mp3).size === 0) audioIssues.push(`${ed.locale} 音频文件缺失/为空`)
      if (!html.includes('<audio')) audioIssues.push(`${ed.pageFile} 无 audio 标签`)
      if (!html.includes(`src="${ed.audio.file}"`)) audioIssues.push(`${ed.pageFile} audio src 不对`)
    } else {
      if (html.includes('<audio')) audioIssues.push(`${ed.pageFile} 音频失败却仍在页面上放了 audio 标签`)
      if (!html.includes('本期无音频')) audioIssues.push(`${ed.pageFile} 未标注本期无音频`)
    }
  }
  add(audioIssues.length === 0, '音频与页面一致', audioIssues.length ? audioIssues.slice(0, 3).join('；') : '音频在位可播 / 失败已显式标注')

  // ── 15. 立场标注逐条出现在条目的徽章里（不是全文里撞巧出现）──
  const stanceMiss = []
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const { ed, it } of entries) {
    const html = pageHtml.get(ed.pageFile) ?? ''
    const st = STANCE_LABEL[it.stance] ?? it.stance
    const re = new RegExp(`<article class="item" data-url="${escRe(esc(it.url))}"[\\s\\S]*?</article>`)
    const chunk = re.exec(html)?.[0] ?? ''
    if (!st || !chunk.includes(`<span class="badge">${st}</span>`)) stanceMiss.push(`${ed.pageFile} 条目缺立场徽章：${it.title.slice(0, 24)}`)
  }
  add(stanceMiss.length === 0, '立场标注逐条可见', stanceMiss.length ? stanceMiss.slice(0, 3).join('；') : '每条都带来源立场徽章')

  return finish(rows)
}

function finish(rows) {
  const failed = rows.filter((r) => !r.ok).length
  const lines = rows.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
  return { ok: failed === 0, total: rows.length, failed, lines, rows }
}

// ─────────────────────────────────────────────────────── 反向验证

function goodLedger(nowMs) {
  const since = new Date(nowMs - 24 * 3600_000).toISOString()
  const pub = new Date(nowMs - 2 * 3600_000).toISOString()
  const enEd = {
    langId: 'en', locale: 'en-US', label: '英语', nativeName: 'English', pageFile: 'news-en-US.html',
    audio: { ok: true, file: 'audio/en-US.mp3', duration: 12.3, error: null },
    counts: { items: 1, sourcesOk: 1, sourcesTotal: 1 },
    countries: [{
      cc: 'US', name: '美国', sourceCount: 1,
      items: [{
        title: 'Senate approves budget bill', summaryNative: 'The Senate approved the budget bill on Monday.',
        summaryZh: '参议院周一通过了预算案。', url: 'https://example.org/a', sourceId: 'nyt', sourceName: 'The New York Times',
        stance: 'private', via: 'rss', publishedAt: pub, also: [], fallback: null,
      }],
    }],
    sources: [{ id: 'nyt', name: 'The New York Times', cc: 'US', stance: 'private', ok: true, count: 1, droppedUndated: 0, error: null }],
  }
  const arEd = {
    langId: 'ar', locale: 'ar-SA', label: '阿拉伯语', nativeName: 'العربية', pageFile: 'news-ar-SA.html',
    audio: { ok: false, file: 'audio/ar-SA.mp3', duration: null, error: 'offline' },
    counts: { items: 1, sourcesOk: 1, sourcesTotal: 2 },
    countries: [{
      cc: 'SA', name: '沙特阿拉伯', sourceCount: 2,
      items: [{
        title: 'المملكة تعلن ميزانية جديدة', summaryNative: 'أعلنت المملكة عن ميزانية جديدة للعام المقبل.',
        summaryZh: '沙特公布了明年新预算。', url: 'https://example.org/b', sourceId: 'ajel', sourceName: 'عاجل',
        stance: 'private', via: 'rss', publishedAt: pub, also: [], fallback: null,
      }],
    }],
    sources: [
      { id: 'ajel', name: 'عاجل', cc: 'SA', stance: 'private', ok: true, count: 1, droppedUndated: 0, error: null },
      { id: 'gnews-sa-ar', name: 'Google News 沙特阿语版', cc: 'SA', stance: 'aggregator', ok: false, count: null, droppedUndated: null, error: 'HTTP 503' },
    ],
  }
  const editions = [enEd, arEd]
  return {
    date: dateLabel(nowMs), generatedAt: new Date(nowMs).toISOString(), nowMs, since, windowHours: 24,
    counts: {
      languages: editions.length, items: 2, sourcesOk: 3, sourcesTotal: 4, sourcesFailed: 1,
      audioOk: 1, audioFailed: 1,
    },
    editions,
  }
}

function materialize(ledger, dir) {
  mkdirSync(join(dir, 'audio'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), renderIndex(ledger), 'utf8')
  for (const ed of ledger.editions) {
    writeFileSync(join(dir, ed.pageFile), renderEdition(ledger, ed), 'utf8')
    if (ed.audio?.ok) writeFileSync(join(dir, ed.audio.file), 'ID3fakeaudio', 'utf8')
  }
  writeFileSync(join(dir, 'items.json'), JSON.stringify(ledger, null, 2), 'utf8')
}

/**
 * 反向验证：好数据必须 PASS；随后逐个凿洞，每个洞都必须 FAIL。
 * 返回 { goodOk, cases: [{name, caught}] }，供 vitest 与 CLI 断言。
 */
export function selftest() {
  const nowMs = Date.parse('2026-12-21T12:00:00Z')
  const dir = mkdtempSync(join(tmpdir(), 'objnews-selftest-'))
  const cases = []
  const run = (mutate) => {
    const ledger = goodLedger(nowMs)
    const d = join(dir, `c${cases.length}`)
    mkdirSync(d, { recursive: true })
    // 先按正常产物落盘，再凿洞
    materialize(ledger, d)
    const post = mutate({ ledger, d })
    if (post) post({ ledger, d })
    const res = checkNews(d)
    return res
  }
  let goodOk = false
  try {
    const good = run(() => {})
    goodOk = good.ok
    const sample = () => {
      const l = goodLedger(nowMs)
      const d = join(dir, `h${cases.length}`)
      mkdirSync(d, { recursive: true })
      materialize(l, d)
      return { l, d }
    }
    const hole = (name, fn) => {
      const { l, d } = sample()
      fn({ l, d })
      const res = checkNews(d)
      cases.push({ name, caught: !res.ok })
    }
    hole('删掉台账', ({ d }) => rmSync(join(d, 'items.json')))
    hole('删掉一个语种页', ({ d }) => rmSync(join(d, 'news-en-US.html')))
    hole('总览漏索引语种页', ({ d }) => writeFileSync(join(d, 'index.html'), readFileSync(join(d, 'index.html'), 'utf8').replaceAll('href="news-en-US.html"', 'href="x.html"')))
    hole('伪造台账外链接', ({ d }) => { const p = join(d, 'news-en-US.html'); writeFileSync(p, readFileSync(p, 'utf8').replace('</footer>', '<a href="https://evil.example/x">x</a></footer>')) })
    hole('页面条目与台账不一致', ({ d }) => { const p = join(d, 'news-en-US.html'); writeFileSync(p, readFileSync(p, 'utf8').replace('data-url="https://example.org/a"', 'data-url="https://example.org/zzz"')) })
    hole('计数被改', ({ l, d }) => { l.counts.items = 9; writeFileSync(join(d, 'items.json'), JSON.stringify(l)) })
    hole('占位文本', ({ d }) => { const p = join(d, 'news-en-US.html'); writeFileSync(p, readFileSync(p, 'utf8').replace('Senate approves budget bill', 'TODO')) })
    hole('失败信源写成 0 条', ({ l, d }) => { l.editions[1].sources[1].count = 0; writeFileSync(join(d, 'items.json'), JSON.stringify(l)) })
    hole('摘要超长', ({ l, d }) => { l.editions[0].countries[0].items[0].summaryZh = '很长'.repeat(60); writeFileSync(join(d, 'items.json'), JSON.stringify(l)) })
    hole('摘要是信源视角', ({ l, d }) => { l.editions[0].countries[0].items[0].summaryZh = '内容为预算案相关报道。'; writeFileSync(join(d, 'items.json'), JSON.stringify(l)); materialize(l, d) })
    hole('HTML 源码残留', ({ l, d }) => { l.editions[0].countries[0].items[0].summaryNative = '<div>ok</div>'; writeFileSync(join(d, 'items.json'), JSON.stringify(l)); materialize(l, d) })
    hole('条目超出 24 小时窗', ({ l, d }) => { l.editions[0].countries[0].items[0].publishedAt = new Date(nowMs - 72 * 3600_000).toISOString(); writeFileSync(join(d, 'items.json'), JSON.stringify(l)); materialize(l, d) })
    hole('RTL 方向渲染错', ({ d }) => { const p = join(d, 'news-ar-SA.html'); writeFileSync(p, readFileSync(p, 'utf8').replace('dir="rtl"', 'dir="ltr"')) })
    hole('音频声明 ok 但文件缺失', ({ d }) => rmSync(join(d, 'audio/en-US.mp3')))
    hole('音频失败却放了 audio 标签', ({ l, d }) => { materialize(l, d); const p = join(d, 'news-ar-SA.html'); writeFileSync(p, readFileSync(p, 'utf8').replace('本期无音频', '<audio src="audio/ar-SA.mp3"></audio>')); writeFileSync(p, readFileSync(p, 'utf8')) })
    hole('立场标注缺失', ({ d }) => { const p = join(d, 'news-en-US.html'); writeFileSync(p, readFileSync(p, 'utf8').replaceAll('<span class="badge">私营</span>', '')) })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return { goodOk, cases, allCaught: goodOk && cases.every((c) => c.caught) }
}

// ── CLI ──
function isMainModule() {
  const entry = process.argv[1]
  if (!entry) return false
  try { return pathToFileURL(resolve(entry)).href === import.meta.url } catch { return false }
}
const isMain = isMainModule()
if (isMain) {
  const args = process.argv.slice(2)
  if (!args.includes('--dir')) {
    const r = selftest()
    console.log(`[objective-news] selftest：好数据 ${r.goodOk ? 'PASS' : 'FAIL'}，反向验证 ${r.cases.filter((c) => c.caught).length}/${r.cases.length} 凿洞被抓`)
    for (const c of r.cases) console.log(`  ${c.caught ? 'PASS' : 'FAIL'} ${c.name}`)
    process.exit(r.allCaught ? 0 : 1)
  }
  const dir = args[args.indexOf('--dir') + 1]
  const res = checkNews(dir)
  for (const line of res.lines) console.log(line)
  process.exit(res.ok ? 0 : 1)
}
