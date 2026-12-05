// check_weekly.mjs —— 周报门禁 + 反向验证
//
// 周报的版面结构和日报不同（没有「每条恰好落在一页」这种条目流约束），
// 所以判据另写一份，但**判定的路径与日报一致**：读盘上的 HTML 与 items.json，
// 不读内存对象。周报最容易被糊弄的地方是「归纳文字里塞了原文没有的数字」和
// 「主线其实只是把一条摘要复述一遍」——这两条都必须能机器判死。
//
// 检查项：
//   1. 台账在位可解析，且带 weekly 块（没有 weekly 块 = 这不是一份周报）
//   2. 头版与各版页面在位，头版索引到每一版
//   3. 页面上的每个外链都在台账里（模型编 URL 的机器闸）
//   4. 周报引用的每个条目 id 都在台账里，且落在它该在的那一版页面上
//   5. **每一块归纳文字都过了数字对账**（读回台账里的文字，按它引用的条目素材重算）
//   6. 归纳文字不是信源视角（「本文」「该报道」「内容围绕」）
//   7. 数字卡片：值能在原文里找到，且不是社区热度（下载/点赞/评论/star）
//   8. 台账里的文字确实出现在对应页面上（渲染层改坏了要能抓住）
//   9. 每版有主线，或明确留白（不许用空版面冒充「这周没内容」）
//  10. 计数一致：成稿数 = 被引用的条目数；分版条目数之和 = 选稿数
//  11. 无占位文本、无全角弯引号、无 HTML 源码残留
//  12. 被相关性闸挡掉的条目不出现在页面上
import { readFileSync, existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { esc } from './render.mjs'
import { renderWeeklyIndex, renderWeeklySection } from './render_weekly.mjs'
import { grounded } from './curate.mjs'
import { metaPerspective } from './content.mjs'

const PLACEHOLDERS = ['待补', 'TODO', 'FIXME', 'Lorem ipsum', 'undefined', 'NaN', '[object Object]']
const EMPTY_MARK = '本版这周没有通过数字对账的主线'
const LEAD_EMPTY_MARK = '本期头条没有通过数字对账'

function decodeEntities(s) {
  return String(s)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

function linksOf(html) {
  const out = []
  const re = /href="([^"]+)"/g
  let m
  while ((m = re.exec(html)) !== null) out.push(decodeEntities(m[1]))
  return out
}

/** 台账里的条目 → 素材文本（标题 + 摘要）。 */
function materialOf(it) {
  return String(it.material ?? `${it.title ?? ''} ${it.summary ?? ''}`).trim()
}

/**
 * 门禁主体。
 * @param {string} outDir 产物目录
 * @returns {{ok:boolean,total:number,failed:number,rows:Array,lines:string[]}}
 */
export function checkWeekly(outDir) {
  const rows = []
  const add = (ok, name, detail) => rows.push({ ok, name, detail })

  const ledgerPath = join(outDir, 'items.json')
  if (!existsSync(ledgerPath)) {
    add(false, '台账存在', 'items.json 缺失——没有台账就没有判据的依据（缺输入 = 判死）')
    return finish(rows)
  }
  let ledger
  try {
    ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  } catch (e) {
    add(false, '台账可解析', `解析失败：${e?.message ?? e}`)
    return finish(rows)
  }
  add(true, '台账可解析', '')
  const weekly = ledger.weekly
  if (!weekly || typeof weekly !== 'object') {
    add(false, '周报块存在', 'items.json 里没有 weekly 段——这份产物不是周报')
    return finish(rows)
  }
  add(true, '周报块存在', '')

  const sections = ledger.sections ?? []
  const items = sections.flatMap((s) => s.items ?? [])
  const byId = new Map(items.map((it) => [it.id, it]))
  const urls = new Set(items.flatMap((it) => [it.url, ...(it.also ?? []).map((a) => a.url)]).filter(Boolean))
  const pages = ['index.html', ...sections.map((s) => s.pageFile)]

  // ── 2. 页面在位且互相索引 ──
  for (const p of pages) add(existsSync(join(outDir, p)), `页面在位：${p}`, existsSync(join(outDir, p)) ? '' : '文件不存在')
  if (!existsSync(join(outDir, 'index.html'))) return finish(rows)
  const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8')
  const indexLinks = linksOf(indexHtml)
  for (const s of sections) {
    add(indexLinks.includes(s.pageFile), `头版索引到 ${s.pageFile}`, indexLinks.includes(s.pageFile) ? '' : '头版没有链接到该版')
  }

  const pageHtml = new Map()
  for (const p of pages) if (existsSync(join(outDir, p))) pageHtml.set(p, readFileSync(join(outDir, p), 'utf8'))

  // ── 3. 链接可溯源 ──
  const stray = []
  for (const [p, html] of pageHtml) {
    for (const href of linksOf(html)) {
      if (href.startsWith('#') || href.startsWith('mailto:')) continue
      if (href.endsWith('.html')) continue
      if (href.endsWith('items.json')) continue
      if (!urls.has(href)) stray.push(`${p} → ${href}`)
    }
  }
  add(stray.length === 0, '链接可溯源（页面上每个外链都在台账里）', stray.length ? `${stray.length} 条：${stray.slice(0, 3).join(' | ')}` : '')

  // ── 4/5. 引用可解析、每块都过数字对账 ──
  const blocks = []
  if (weekly.lead) {
    const paras = (weekly.lead.paragraphs ?? []).filter(Boolean)
    blocks.push({
      kind: 'lead', text: paras.join('\n'), lines: paras,
      ids: weekly.lead.items ?? [], page: 'index.html',
    })
  }
  for (const b of weekly.briefs ?? []) blocks.push({ kind: 'brief', text: b.text, ids: b.items ?? [], page: 'index.html', name: b.headline })
  for (const t of weekly.trends ?? []) blocks.push({ kind: 'trend', text: t.text, ids: t.items ?? [], page: 'index.html', name: t.title })
  for (const s of sections) {
    const sec = weekly.sections?.[s.id] ?? {}
    for (const t of sec.threads ?? []) blocks.push({ kind: 'thread', text: t.text, ids: t.items ?? [], page: s.pageFile, name: t.title, section: s.id })
  }

  const badCite = blocks.filter((b) => !b.ids.length || b.ids.some((id) => !byId.has(id)))
  add(badCite.length === 0, '归纳引用的条目都在台账里', badCite.length ? `${badCite.length} 块引用了不存在的条目` : `${blocks.length} 块全部可解析`)

  const ungrounded = blocks.filter((b) => {
    if (b.ids.some((id) => !byId.has(id))) return false
    const mat = b.ids.map((id) => materialOf(byId.get(id))).join('\n')
    return !grounded(b.text, mat).ok
  })
  add(ungrounded.length === 0, '归纳文字过数字对账（数字都能在所引条目里找到）',
    ungrounded.length ? `${ungrounded.length} 块：${ungrounded.slice(0, 2).map((b) => `${b.kind}:${grounded(b.text, b.ids.map((id) => materialOf(byId.get(id))).join('\n')).missing.join(',')}`).join(' | ')}` : '')

  const metaHits = blocks.filter((b) => metaPerspective(b.text).hit)
  add(metaHits.length === 0, '归纳不是信源视角（无「本文/该报道/内容围绕」）',
    metaHits.length ? `${metaHits.length} 块：${metaHits.slice(0, 2).map((b) => `${b.kind}:${metaPerspective(b.text).id}`).join(' | ')}` : '')

  // ── 5b. 归纳里不许出现社区热度 ──
  const heatBlocks = blocks.filter((b) => /下载量|下载次数|\d+\s*次下载|点赞|评论数|stars?\b/i.test(b.text))
  add(heatBlocks.length === 0, '归纳不写社区热度（下载/点赞/评论）',
    heatBlocks.length ? `${heatBlocks.length} 块：${heatBlocks.slice(0, 2).map((b) => b.kind).join(' | ')}` : '')

  // ── 6. 数字卡片 ──
  const nums = weekly.numbers ?? []
  const badNums = nums.filter((n) => {
    const it = byId.get(n.items?.[0])
    if (!it) return true
    if (/下载量|下载次数|\d+\s*次下载|点赞|评论数|stars?\b/i.test(`${n.label} ${n.text}`)) return true
    return !grounded(`${n.value} ${n.text}`, materialOf(it)).ok
  })
  add(badNums.length === 0, '数字卡片有出处且不是社区热度',
    badNums.length ? `${badNums.length} 张不合规：${badNums.slice(0, 2).map((n) => n.label).join(' | ')}` : `${nums.length} 张`)

  // ── 7. 条目落在它该在的那一版 ──
  const misplaced = []
  for (const s of sections) {
    const sec = weekly.sections?.[s.id] ?? {}
    const html = pageHtml.get(s.pageFile) ?? ''
    for (const t of sec.threads ?? []) {
      for (const id of t.items ?? []) {
        const it = byId.get(id)
        if (!it) continue
        if (!html.includes(esc(it.url))) misplaced.push(`${s.pageFile} 缺少 ${id}`)
      }
    }
  }
  add(misplaced.length === 0, '主线的支撑条目出现在对应版面上', misplaced.length ? `${misplaced.length} 处：${misplaced.slice(0, 3).join(', ')}` : '')

  // ── 8. 台账文字确实在页面上（渲染层与台账不许各说各话）──
  const notRendered = []
  for (const b of blocks) {
    const html = pageHtml.get(b.page) ?? ''
    // 头条是多段，逐段核（整段拼起来带换行，页面上是 <p> 分隔，拼串匹配必然失败）
    const lines = b.lines ?? [b.text]
    if (!lines.every((line) => html.includes(esc(line)))) {
      notRendered.push(`${b.page}:${b.kind}:${(b.name ?? '').slice(0, 12)}`)
    }
  }
  add(notRendered.length === 0, '台账文字与页面一致', notRendered.length ? `${notRendered.length} 处：${notRendered.slice(0, 3).join(' | ')}` : '')

  // ── 9. 每版有主线，或明确留白 ──
  const empties = []
  for (const s of sections) {
    const sec = weekly.sections?.[s.id] ?? {}
    const html = pageHtml.get(s.pageFile) ?? ''
    const hasThreads = (sec.threads ?? []).length > 0
    if (!hasThreads && !html.includes(EMPTY_MARK)) empties.push(s.name)
  }
  add(empties.length === 0, '空版必须留白（不许用空版面冒充「没内容」）', empties.length ? `${empties.join('、')} 既无主线也无留白说明` : '')

  // ── 9b. 归纳覆盖：整期空掉不是「这周没新闻」，是这层坏了 ──
  //
  // 2026-12-05 实测：网关连丢 7 次调用，整期周报只剩头条一条摘要，
  // 而当时门禁全绿（空版有留白说明，计数也自洽）。**内容层整体失败必须判红**，
  // 否则「什么都没写出来」会以「成功」的退出码交付。
  const withThreads = sections.filter((s) => (weekly.sections?.[s.id]?.threads ?? []).length > 0).length
  add(withThreads >= Math.ceil(sections.length * 2 / 3), '主线覆盖达标（至少 2/3 的版有归纳）',
    `${withThreads}/${sections.length} 版有主线`)
  add((weekly.briefs ?? []).length >= 3, '本周要闻至少 3 条', `${(weekly.briefs ?? []).length} 条`)
  add((weekly.trends ?? []).length >= 1, '本周脉络至少 1 条', `${(weekly.trends ?? []).length} 条`)

  if (!weekly.lead && !indexHtml.includes(LEAD_EMPTY_MARK)) {
    add(false, '头条留白要写明', '头版没有头条，也没有留白说明')
  } else if (weekly.lead) {
    add(true, '头条在位', '')
  }

  // ── 10. 计数一致 ──
  const cited = new Set()
  for (const b of blocks) for (const id of b.ids) cited.add(id)
  for (const n of nums) for (const id of n.items ?? []) cited.add(id)
  const c = ledger.counts ?? {}
  add(c.stories === cited.size, '成稿数 = 被引用的条目数', c.stories === cited.size ? `${cited.size} 条` : `台账写 ${c.stories}，实际 ${cited.size}`)
  const sumSelected = sections.reduce((n, s) => n + (s.items ?? []).length, 0)
  add(c.selected === sumSelected, '选稿数与分版条目数一致', c.selected === sumSelected ? '' : `台账 ${c.selected} ≠ 分版合计 ${sumSelected}`)
  add(c.items >= (c.selected ?? 0), '收录数不小于选稿数', '')

  // ── 11. 占位 / 弯引号 / HTML 残留 ──
  const junk = []
  for (const [p, html] of pageHtml) {
    for (const ph of PLACEHOLDERS) if (html.includes(ph)) junk.push(`${p}:${ph}`)
  }
  add(junk.length === 0, '无占位文本', junk.length ? junk.slice(0, 3).join(', ') : '')
  const textHits = []
  for (const [p, html] of pageHtml) {
    const texts = [
      ...[...html.matchAll(/<p class="txt">([\s\S]*?)<\/p>/g)].map((m) => m[1]),
      ...[...html.matchAll(/<p class="lede">([\s\S]*?)<\/p>/g)].map((m) => m[1]),
      ...[...html.matchAll(/<h3>([\s\S]*?)<\/h3>/g)].map((m) => m[1]),
    ]
    for (const t of texts) {
      const d = decodeEntities(t)
      if (/<\/?(?:div|span|a|p|br|img)\b[^>]*>/i.test(d)) textHits.push(`${p}:html`)
      if (/[‘’“”]/.test(d)) textHits.push(`${p}:quote`)
    }
  }
  add(textHits.length === 0, '文本块无 HTML 残留、无全角弯引号', textHits.length ? textHits.slice(0, 3).join(', ') : '')

  // ── 12. 被过滤条目未出现 ──
  const filtered = (ledger.filtered ?? []).map((f) => f?.url).filter(Boolean)
  const leaked = filtered.filter((u) => [...pageHtml.values()].some((html) => decodeEntities(html).includes(u)))
  add(leaked.length === 0, '被过滤的条目未出现在页面上', leaked.length ? `泄漏 ${leaked.length} 条` : `过滤 ${filtered.length} 条，均未出现`)

  return finish(rows)
}

function finish(rows) {
  const failed = rows.filter((r) => !r.ok)
  return {
    ok: failed.length === 0,
    total: rows.length,
    failed: failed.length,
    rows,
    lines: rows.map((r) => `[${r.ok ? 'PASS' : 'FAIL'}] ${r.name}${r.detail ? ' — ' + r.detail : ''}`),
  }
}

// ────────────────────────────────────────────── 反向验证

/** 合成一棵好树：两版、三条条目，周报块齐备。渲染走**真渲染器**。 */
function makeGoodFixture() {
  const now = Date.parse('2026-12-05T05:00:00Z')
  const mk = (id, section, n) => ({
    id,
    title: `Fixture story ${n} launches a 2M token model`,
    zhTitle: `夹具新闻 ${n}：把上下文做到 200 万 token`,
    url: `https://example.com/${id}`,
    sourceName: 'Fixture Source',
    section,
    sectionName: section,
    lang: 'zh',
    publishedAt: new Date(now - 3600_000).toISOString(),
    material: `Fixture story ${n} launches a 2M token model. The model costs 0.5 dollars per task.`,
    also: [],
  })
  const a = mk('a', 'model', 1)
  const b = mk('b', 'model', 2)
  const c = mk('c', 'tool', 3)
  const e = mk('d', 'tool', 4)
  const f = mk('e', 'tool', 5)
  const sections = [
    { id: 'model', name: '模型发布', short: '模型', desc: 'd', pageNo: '02', pageFile: 'p02-model.html', items: [a, b] },
    { id: 'tool', name: '工具应用', short: '工具', desc: 'd', pageNo: '03', pageFile: 'p03-tool.html', items: [c, e, f] },
  ]
  const weekly = {
    lead: { paragraphs: ['模型发布：夹具新闻 1 把上下文做到 200 万 token，单任务成本 0.5 美元。', '同一周夹具新闻 2 也发布了 200 万 token 的模型。'], items: ['a', 'b'] },
    briefs: [
      { headline: '工具侧也跟进', text: '夹具新闻 3 把单任务成本压到 0.5 美元，面向工具链。', items: ['c'] },
      { headline: '夹具新闻 4 跟进', text: '夹具新闻 4 也把单任务成本压到 0.5 美元，工具链开始按任务计价。', items: ['d'] },
      { headline: '夹具新闻 5 落地', text: '夹具新闻 5 把 200 万 token 的模型接进工具链，单任务成本 0.5 美元。', items: ['e'] },
    ],
    trends: [{ title: '长上下文成为主线', text: '夹具新闻 1 与夹具新闻 3 都把成本压到 0.5 美元，上下文做到 200 万 token，长上下文从模型参数变成产品默认。', items: ['a', 'c'] }],
    numbers: [{ label: '单任务成本', value: '0.5', text: '夹具新闻 3 的单任务成本为 0.5 美元。', items: ['c'] }],
    sections: {
      model: { threads: [{ title: '两百万 token 成标配', text: '夹具新闻 1 与夹具新闻 2 同周发布 200 万 token 模型，单任务成本 0.5 美元，长上下文从卖点变成基线。', items: ['a', 'b'] }] },
      tool: { threads: [{ title: '成本压到半美元', text: '夹具新闻 3 把单任务成本压到 0.5 美元，工具链开始按任务计价。', items: ['c'] }] },
    },
    dropped: [],
  }
  const report = {
    edition: 'weekly',
    issueNo: 49,
    generatedAt: new Date(now).toISOString(),
    nowMs: now,
    windowHours: 168,
    windowLabel: '11/28 — 12/05',
    tzLabel: 'UTC+8',
    counts: { items: 5, selected: 5, stories: 5, sourcesOk: 2, sourcesTotal: 2, sourcesFailed: 0, crossSource: 0, filtered: 0 },
    sections,
    pageCount: sections.length + 1,
    pageOf: new Map(sections.map((s) => [s.id, s.pageNo])),
    weekly,
    sources: [
      { id: 'fx', name: 'Fixture Source', sectionName: '模型发布', ok: true, count: 3 },
    ],
  }
  return { report, sections, weekly }
}

function writeFixture(dir, report, sections, weekly) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.html'), renderWeeklyIndex(report), 'utf8')
  for (const s of sections) writeFileSync(join(dir, s.pageFile), renderWeeklySection(report, s), 'utf8')
  writeFileSync(join(dir, 'items.json'), JSON.stringify({
    issueNo: report.issueNo,
    edition: 'weekly',
    generatedAt: report.generatedAt,
    windowHours: report.windowHours,
    windowLabel: report.windowLabel,
    counts: report.counts,
    sections: sections.map((s) => ({
      id: s.id, name: s.name, pageFile: s.pageFile,
      items: s.items.map((it) => ({
        id: it.id, title: it.title, zhTitle: it.zhTitle, url: it.url,
        sourceName: it.sourceName, lang: it.lang, publishedAt: it.publishedAt,
        material: it.material, also: it.also,
      })),
    })),
    weekly,
    filtered: [],
    sources: report.sources,
  }, null, 2), 'utf8')
}

/** 反向验证：好树先过，再逐个凿洞，逐个必须被抓。 */
export function selftest() {
  const root = join(tmpdir(), `ai-weekly-selftest-${process.pid}-${Date.now()}`)
  const lines = []
  const good = join(root, 'good')
  const { report, sections, weekly } = makeGoodFixture()
  writeFixture(good, report, sections, weekly)

  const base = checkWeekly(good)
  lines.push(`[${base.ok ? 'PASS' : 'FAIL'}] 好数据放行（${base.total - base.failed}/${base.total}）`)
  if (!base.ok) for (const r of base.rows.filter((x) => !x.ok)) lines.push(`      ↳ ${r.name} — ${r.detail}`)

  const clone = (name) => {
    const d = join(root, name)
    writeFixture(d, report, sections, JSON.parse(JSON.stringify(weekly)))
    return d
  }

  const holes = [
    {
      name: '台账缺失 → 判死',
      apply: (d) => rmSync(join(d, 'items.json')),
      expect: (r) => !r.ok && r.rows.some((x) => x.name === '台账存在' && !x.ok),
    },
    {
      name: '周报块缺失 → 判死',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        delete led.weekly
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name === '周报块存在' && !x.ok),
    },
    {
      name: '详情页缺失 → 判死',
      apply: (d) => rmSync(join(d, 'p03-tool.html')),
      expect: (r) => !r.ok,
    },
    {
      name: '页面多一条台账外链接 → 抓到',
      apply: (d) => {
        const p = join(d, 'index.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace('</footer>', '<a href="https://evil.example/x">x</a></footer>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('链接可溯源') && !x.ok),
    },
    {
      name: '归纳里编一个数字 → 抓到（数字对账）',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.weekly.trends[0].text = led.weekly.trends[0].text.replace('200 万', '900 万')
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('数字对账') && !x.ok),
    },
    {
      name: '归纳写成信源视角 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.weekly.briefs[0].text = '本文介绍了夹具新闻 3 把单任务成本压到 0.5 美元。'
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('信源视角') && !x.ok),
    },
    {
      name: '引用不存在的条目 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.weekly.briefs[0].items = ['ghost']
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('都在台账里') && !x.ok),
    },
    {
      name: '归纳里写社区热度 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.weekly.briefs[0].text = '夹具新闻 3 在社区拿到 1734 次下载，单任务成本 0.5 美元。'
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('归纳不写社区热度') && !x.ok),
    },
    {
      name: '数字卡片写社区热度 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.weekly.numbers[0] = { label: '下载量', value: '1734', text: '下载 1734 次。', items: ['c'] }
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('社区热度') && !x.ok),
    },
    {
      name: '台账文字没印到页面上 → 抓到',
      apply: (d) => {
        const p = join(d, 'p02-model.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace('从卖点变成基线', '从卖点变成历史'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('台账文字与页面一致') && !x.ok),
    },
    {
      name: '空版却不留白 → 抓到',
      apply: (d) => {
        // 台账说 tool 版没有主线，页面却是用有主线的页面渲染的
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.weekly.sections.tool.threads = []
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('空版必须留白') && !x.ok),
    },
    {
      name: '计数被改 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.counts.stories = 99
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('成稿数') && !x.ok),
    },
    {
      name: '占位文本出现 → 抓到',
      apply: (d) => {
        const p = join(d, 'index.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace('</footer>', '<p>待补</p></footer>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('无占位文本') && !x.ok),
    },
    {
      name: '被过滤条目泄漏到页面 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const led = JSON.parse(readFileSync(p, 'utf8'))
        led.filtered = [{ url: 'https://example.com/a', reason: 'x' }]
        writeFileSync(p, JSON.stringify(led), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('被过滤') && !x.ok),
    },
  ]

  for (const h of holes) {
    const d = clone(`hole-${lines.length}`)
    try {
      h.apply(d)
      const r = checkWeekly(d)
      const ok = h.expect(r)
      lines.push(`[${ok ? 'PASS' : 'FAIL'}] 凿洞被抓：${h.name}`)
      if (!ok) lines.push(`      ↳ 实际：${r.lines.filter((l) => l.startsWith('[FAIL]')).join(' ; ') || '（全绿）'}`)
    } catch (e) {
      lines.push(`[FAIL] 凿洞执行失败：${h.name} — ${e?.message ?? e}`)
    }
    rmSync(d, { recursive: true, force: true })
  }

  // 不该误报：没有数字卡片、没有要闻时，好树仍然过
  const lean = clone('lean')
  try {
    const led = JSON.parse(readFileSync(join(lean, 'items.json'), 'utf8'))
    led.weekly.numbers = []
    writeFileSync(join(lean, 'items.json'), JSON.stringify(led), 'utf8')
    const r = checkWeekly(lean)
    // 台账与页面此时不一致（页面有要闻与数字），这是真实的不一致，应判红——
    // 所以这里改用**重新渲染**的产物验证「没有要闻/数字也能出报」。
    const rep2 = { ...report, weekly: led.weekly, counts: { ...report.counts } }
    rmSync(lean, { recursive: true, force: true })
    writeFixture(lean, rep2, sections, led.weekly)
    const r2 = checkWeekly(lean)
    lines.push(`[${r2.ok ? 'PASS' : 'FAIL'}] 不该误报：没有数字卡片也能过（${r.total}）`)
    if (!r2.ok) for (const x of r2.rows.filter((y) => !y.ok)) lines.push(`      ↳ ${x.name} — ${x.detail}`)
  } catch (e) {
    lines.push(`[FAIL] 不该误报用例执行失败：${e?.message ?? e}`)
  }

  rmSync(root, { recursive: true, force: true })
  const failed = lines.filter((l) => l.startsWith('[FAIL]'))
  return { ok: failed.length === 0, lines }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = selftest()
  for (const l of r.lines) console.log(l)
  process.exit(r.ok ? 0 : 1)
}
