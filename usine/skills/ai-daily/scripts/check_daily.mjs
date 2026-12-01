// check_daily.mjs —— 出报门禁 + 反向验证
//
// **纪律 1：好数据放行是第一条断言。** 坏数据测试只能证明「能抓到坏」，
// 证明不了「没把好的也一起抓了」。所以本文件把检查拆成两层：
//
//   checkDaily()  —— 对真实产物跑的门禁（读盘上的 HTML，不读内存里的对象）
//   selftest()    —— 反向验证：合成一棵**好树**先过，再逐个凿洞，逐个必须被抓
//
// **检查项**（每条都对着「落盘 → 读回 → 判定」这条真实路径）：
//   1. items.json 存在且可解析（缺输入 = 判死，不是「没数据就跳过」）
//   2. 头版与每个详情页都存在
//   3. 头版引用的每个详情页都存在，且每个详情页都能被头版索引到
//   4. **每条条目在恰好一个详情页里出现**（不漏、不重）
//   5. **页面上出现的每个链接都在 items.json 里**（不许有台账外的链接——
//      这是「模型编了个 URL」的机器闸）
//   6. 头版三张数字卡 = items.json 的真实计数（不许改数）
//   7. 全站没有占位文本（待补 / TODO / Lorem / undefined / NaN）
//   8. 失败的信源显示为「失败」，不允许显示成「0 条」
//   9. **摘要在长度上限内**（详情页贴摘要，不贴整篇正文）
//  10. **被相关性闸挡掉的条目不许出现在任何页面**
//  11. **文本块里没有 HTML 源码残留、没有全角弯引号**
//
// 9–11 是 2026-12-01 人工核验后补的——那一版门禁全绿，但人眼看到的是：
// 中文源把整篇汽车新闻当摘要贴进版面、InfoQ 的双重转义 HTML 露在摘要里、
// 英文专名里的 `’` 被中文衬线字体渲染成 `Anthropic’ s`。
// **门禁管「一致」，管不了「对」**；这三条是把「对」也变成机器可判的部分。
import { readFileSync, existsSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { renderIndex, renderSection, esc } from './render.mjs'
import { decodeEntities } from './fetch.mjs'
import { SECTIONS } from './sources.mjs'
import { metaPerspective } from './content.mjs'

const PLACEHOLDERS = ['待补', 'TODO', 'FIXME', 'Lorem ipsum', 'undefined', 'NaN', '[object Object]']

/**
 * 抽页面里的链接（href="..."）。
 *
 * **必须解码实体**：页面里的链接经 `esc()` 转义（`&` → `&amp;`），台账里存的是
 * 原串（`&`）。不解码就比对，两边永远对不上——实测 infoq 的带 utm 参数的链接
 * 全部误判成「台账外链接」且「条目不漏」。
 */
function linksOf(html) {
  const out = []
  const re = /href="([^"]+)"/g
  let m
  while ((m = re.exec(html)) !== null) out.push(decodeEntities(m[1]))
  return out
}

/**
 * 门禁主体。返回 { ok, total, failed, lines }。
 * @param {string} outDir 出报目录
 * @param {object} [report] 内存态报告（只用于交叉核对计数；判定一律读盘）
 */
export function checkDaily(outDir, report = null) {
  const rows = []
  const add = (ok, name, detail) => rows.push({ ok, name, detail })

  // ── 1. 台账在位 ──
  const ledgerPath = join(outDir, 'items.json')
  if (!existsSync(ledgerPath)) {
    add(false, '台账存在', 'items.json 缺失——没有台账就没有判据的依据（缺输入 = 判死）')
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

  const items = (ledger.sections ?? []).flatMap((s) => s.items ?? [])
  // 台账里的链接全集 = **主链接 + 跨源共振链接**。共振链接也是台账的一部分
  // （items[].also[].url），只收主链接会把合法的共振链接判成「台账外链接」。
  const ledgerUrls = new Set(items.flatMap((i) => [i.url, ...(i.also ?? []).map((a) => a.url)]))
  const allPages = ['index.html', ...(ledger.sections ?? []).map((s) => s.pageFile)]

  // ── 2/3. 页面在位且互相索引 ──
  for (const page of allPages) {
    add(existsSync(join(outDir, page)), `页面在位：${page}`, existsSync(join(outDir, page)) ? '' : '文件不存在')
  }
  const indexPath = join(outDir, 'index.html')
  if (!existsSync(indexPath)) return finish(rows)
  const indexHtml = readFileSync(indexPath, 'utf8')
  const indexLinks = linksOf(indexHtml)
  for (const s of ledger.sections ?? []) {
    add(indexLinks.includes(s.pageFile), `头版索引到 ${s.pageFile}`, indexLinks.includes(s.pageFile) ? '' : '头版没有指向该详情页的链接')
  }

  // ── 4. 每条条目恰好落在一个详情页 ──
  //
  // **判据按「出现在几个页面」算，不按「出现几次」算**：同一条新闻的主链接与
  // 跨源共振链接是同一个 URL，在**同一页**里出现两次是正常的（自己的原文链接 +
  // 共振列表里那一条）。按次数判会把正常页判红（实测 2026-12-01：OpenAI 同一篇
  // 文章被 News 与 Blog 两家收录，同页出现两次即误报）。
  // 真正要抓的是「同一条新闻落进两个版」——那是**跨页**重复。
  const pageHtml = new Map()
  for (const s of ledger.sections ?? []) {
    const p = join(outDir, s.pageFile)
    if (!existsSync(p)) continue
    pageHtml.set(s.pageFile, readFileSync(p, 'utf8'))
  }
  const missing = []
  const duplicated = []
  for (const it of items) {
    // 页面上是转义后的链接，比对时把实体解码回来（与 linksOf 同一口径）
    const pages = [...pageHtml.entries()]
      .filter(([, html]) => html.includes(esc(it.url)) || decodeEntities(html).includes(it.url))
      .map(([name]) => name)
    if (pages.length === 0) missing.push(it.url)
    else if (pages.length > 1) duplicated.push(`${it.url} → ${pages.join('+')}`)
  }
  add(missing.length === 0, '条目不漏（每条都在某个详情页）', missing.length ? `漏 ${missing.length} 条：${missing.slice(0, 3).join(', ')}` : `${items.length} 条全部在位`)
  add(duplicated.length === 0, '条目不跨页重复（同一条不落两个版）', duplicated.length ? `跨页重复 ${duplicated.length} 条：${duplicated.slice(0, 3).join(' | ')}` : '')

  // ── 5. 页面上不许有台账外的链接 ──
  const stray = []
  for (const [page, html] of pageHtml) {
    for (const href of linksOf(html)) {
      if (href.startsWith('#') || href.startsWith('mailto:')) continue
      if (href.endsWith('.html')) continue          // 版内导航（下一版/回首页）
      if (!ledgerUrls.has(href)) stray.push(`${page} → ${href}`)
    }
  }
  add(stray.length === 0, '链接可溯源（页面上每个外链都在台账里）', stray.length ? `台账外链接 ${stray.length} 条：${stray.slice(0, 3).join(' | ')}` : '')

  // ── 6. 数字卡 = 真实计数 ──
  const c = ledger.counts ?? {}
  const expectTotal = items.length
  add(c.items === expectTotal, '收录数与条目数一致', c.items === expectTotal ? '' : `台账写 ${c.items}，实际条目 ${expectTotal}`)
  const cardNums = [...indexHtml.matchAll(/class="num">(\d+)/g)].map((m) => Number(m[1]))
  add(cardNums.length === 3, '头版三张数字卡齐', cardNums.length === 3 ? '' : `找到 ${cardNums.length} 张`)
  if (cardNums.length === 3) {
    add(cardNums[0] === expectTotal, '卡片①= 条目数', cardNums[0] === expectTotal ? '' : `卡 ${cardNums[0]} ≠ ${expectTotal}`)
    add(cardNums[1] === (c.sourcesOk ?? -1), '卡片② = 在线信源数', cardNums[1] === c.sourcesOk ? '' : `卡 ${cardNums[1]} ≠ ${c.sourcesOk}`)
    add(cardNums[2] === (c.crossSource ?? -1), '卡片③ = 跨源共振数', cardNums[2] === c.crossSource ? '' : `卡 ${cardNums[2]} ≠ ${c.crossSource}`)
  }

  // ── 7. 占位文本 ──
  const hits = []
  for (const [page, html] of [['index.html', indexHtml], ...pageHtml]) {
    for (const ph of PLACEHOLDERS) {
      if (html.includes(ph)) hits.push(`${page}:${ph}`)
    }
  }
  add(hits.length === 0, '无占位文本', hits.length ? `发现 ${hits.slice(0, 4).join(', ')}` : '')

  // ── 8. 失败信源必须显示为失败 ──
  const failed = (ledger.sources ?? []).filter((s) => !s.ok)
  const badShown = failed.every((s) => indexHtml.includes('失败：'))
  add(badShown, '失败信源如实显示为失败', failed.length === 0 ? '本期无失败信源' : badShown ? '' : '有失败信源但页面上没标「失败」')
  for (const s of failed) {
    add(s.count === null || s.count === undefined, `失败信源计数为 null：${s.name}`, s.count == null ? '' : `写成了 ${s.count}（失败不是 0 条）`)
  }

  // ── 交叉核对内存态（只在有报告对象时）──
  if (report) {
    add(report.counts.items === expectTotal, '内存态与盘上计数一致', report.counts.items === expectTotal ? '' : `内存 ${report.counts.items} ≠ 盘上 ${expectTotal}`)
  }

  // ── 9. 摘要长度上限（版面不是文章全文）──
  //
  // **判据读页面，不读台账**：台账里的 summary 可能是全文，页面上才是给读者看的摘要。
  //
  // **按 URL 配对，不按序号配对**（实测 2026-12-01 踩过）：页面上有些条目**没有摘要段**
  // （HN 的分数被移到 meta 之后，摘要为空就不渲染 <p class="sum">），序号立刻错位，
  // 于是「第 18 条」的摘要被拿去量「第 19 条」的上限 → 误报。
  // URL 是每条 entry 里唯一可靠的锚点。
  const itemByUrl = new Map(items.map((i) => [i.url, i]))
  const overlong = []
  for (const [page, html] of pageHtml) {
    for (const em of html.matchAll(/<article class="entry">([\s\S]*?)<\/article>/g)) {
      const block = em[1]
      const sumM = /<p class="sum">([\s\S]*?)<\/p>/.exec(block)
      if (!sumM) continue
      const text = decodeEntities(sumM[1])
      const urlM = /href="([^"]+)"/.exec(block)
      const url = urlM ? decodeEntities(urlM[1]) : null
      const item = url ? itemByUrl.get(url) : null
      const max = (item?.lang === 'zh' ? 120 : 240) + 1 // +1 留给省略号
      if (text.length > max) overlong.push(`${page} ${url ?? '?'} → ${text.length} 字`)
    }
  }
  add(overlong.length === 0, '摘要在长度上限内（详情页贴摘要，不贴全文）', overlong.length ? `超长 ${overlong.length} 条：${overlong.slice(0, 3).join(', ')}` : '')

  // ── 10. 被相关性闸挡掉的条目不许出现在任何页面 ──
  const filteredUrls = (ledger.filtered ?? []).map((f) => f.url).filter(Boolean)
  const leaked = filteredUrls.filter((u) =>
    [...pageHtml.entries()].some(([, html]) => html.includes(esc(u)) || decodeEntities(html).includes(u)))
  add(leaked.length === 0, '被过滤的条目未出现在页面上', leaked.length ? `泄漏 ${leaked.length} 条：${leaked.slice(0, 2).join(', ')}` : `过滤 ${filteredUrls.length} 条，均未出现`)

  // ── 11. 文本块里不许有 HTML 源码残留或全角弯引号 ──
  //
  // ① HTML 残留：RSS 里双重转义的 HTML（`&lt;div align=&quot;right&quot;&gt;`）
  //    解完实体就是真标签，页面上会显示成源码。实测 2026-12-01 InfoQ 的一条摘要
  //    带着整段 `<div align="right">…点击查看原文…</div>`。
  // ② 全角弯引号：U+2019 在中文衬线字体里是全角字形，英文专名里会显示成
  //    `Anthropic’ s`（撇号后凭空多一格）。数据层已统一成 ASCII 直引号，
  //    页面里再见到弯引号就是漏网。
  const textBlockRes = []
  for (const [page, html] of pageHtml) {
    const blocks = [
      ...[...html.matchAll(/<p class="sum">([\s\S]*?)<\/p>/g)].map((m) => m[1]),
      ...[...html.matchAll(/<h3>([\s\S]*?)<\/h3>/g)].map((m) => m[1]),
      ...[...html.matchAll(/<div class="en">([\s\S]*?)<\/div>/g)].map((m) => m[1]),
    ]
    for (const b of blocks) {
      const t = decodeEntities(b)
      if (/<\/?(?:div|span|a|p|br|img)\b[^>]*>/i.test(t)) textBlockRes.push(`${page}:html`)
      if (/[‘’“”]/.test(t)) textBlockRes.push(`${page}:quote`)
    }
  }
  add(textBlockRes.length === 0, '文本块无 HTML 残留、无全角弯引号', textBlockRes.length ? `发现 ${textBlockRes.slice(0, 3).join(', ')}` : '')

  // ── 12. 摘要必须是「资讯本身」，不是「信源/抓取的自我描述」──
  //
  // **这条是 2026-12-01 人眼核验后的第二道产物**：那一版门禁全绿，但人眼看到的是
  // 「内容为腾讯云数据库 DBTalk 相关分享。」「报道聚焦 Google AI 编程用户……」
  // 「内容围绕单个 Claude Code 会话扩展为智能体团队。」——**这些句子描述的是
  // 「这篇文章/这个内容/这个分享是什么」，不是「这条新闻讲了什么」**。
  // 读者要的是后者；前者等于把工具的抓取动作印在版面上。
  //
  // **判据读页面，不读台账**：渲染层已经会用 displaySummary 兜住，
  // 但门禁要独立复核一遍——渲染层哪天改了，这条判据还能抓住。
  const metaHits = []
  for (const [page, html] of pageHtml) {
    for (const em of html.matchAll(/<article class="entry">([\s\S]*?)<\/article>/g)) {
      const block = em[1]
      const sumM = /<p class="sum">([\s\S]*?)<\/p>/.exec(block)
      if (!sumM) continue
      // **先剥 HTML 标签再判**：摘要是 `<p>文本</p>`，不剥标签的话句首是 `<p>`，
      // 锚在句首的规则一条都命中不了（判据静默失效）。
      const text = decodeEntities(sumM[1]).replace(/<[^>]*>/g, '').trim()
      const mp = metaPerspective(text)
      if (mp.hit) metaHits.push(`${page}:${mp.id}`)
    }
  }
  add(metaHits.length === 0, '摘要是资讯本身（无信源视角的元描述）',
    metaHits.length ? `命中 ${metaHits.length} 处：${metaHits.slice(0, 3).join(', ')}` : '')

  // 头版导语同样判：它是头版最显眼的一段，最容易变成「本文介绍了…」。
  //
  // **判据必须先剥 HTML 标签**：导语块里是 `<p>本文介绍了…</p>`，
  // 不剥标签的话句首是 `<p>` 而不是「本文」，锚在句首的规则**一条都命中不了**
  // ——判据会静默失效（实测踩过：导语判据第一版对 `<p>` 开头的文本恒不命中）。
  const leadHtml = (/<div class="ledebrief">([\s\S]*?)<\/div>/.exec(indexHtml) ?? [])[1] ?? ''
  const leadText = decodeEntities(leadHtml).replace(/<[^>]*>/g, '').trim()
  const leadMp = metaPerspective(leadText)
  add(!leadMp.hit, '头版导语无信源视角的元描述', leadMp.hit ? `命中 ${leadMp.id}` : '')

  // ── 版面不印社区热度（分数 / 评论数）──
  // 「HN 11 分 2 评论」是**社区互动数据**，不是「这条新闻讲了什么」。
  // 摘要改干净了，但同样的数字留在元信息行，读者看到的仍是「工具抓到了什么、
  // 多少人点了赞」——用户点名反感的那类抓取视角元信息。
  //
  // 判据读的是**页面**（渲染层哪天改回去，这条还能抓住）。
  const heatHits = []
  for (const [page, html] of pageHtml) {
    for (const em of html.matchAll(/<div class="src">([\s\S]*?)<\/div>/g)) {
      const text = decodeEntities(em[1]).replace(/<[^>]*>/g, '')
      if (/\d+\s*分\s*\d+\s*评论|points?\s*[:=]?\s*\d+|comments?\s*[:=]?\s*\d+/i.test(text)) {
        heatHits.push(`${page}: ${text.trim().slice(0, 40)}`)
      }
    }
  }
  add(heatHits.length === 0, '版面不印社区热度（分数/评论数）',
    heatHits.length ? `命中 ${heatHits.length} 处：${heatHits.slice(0, 3).join(' | ')}` : '')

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

// ─────────────────────────────────────────────────────── 反向验证

/** 合成一棵好树（两版、各一条）。渲染用**真渲染器**，不走 fake 契约。 */
function makeGoodFixture() {
  const now = Date.parse('2026-12-01T04:00:00Z')
  const mk = (n, id) => ({
    id, title: `Fixture title ${n}`, zhTitle: `夹具标题 ${n}`, summaryZh: `夹具摘要 ${n}`,
    summary: `fixture summary ${n}`, url: `https://example.com/${n}`,
    sourceId: 'fx', sourceName: 'Fixture Source', section: id, sectionName: id,
    lang: 'zh', weight: 0.8, publishedAt: new Date(now - 3600_000).toISOString(),
    also: [], meta: {},
  })
  const sections = [
    { id: 'model', name: '模型发布', short: '模型', desc: 'd', pageNo: '02', pageFile: 'p02-model.html', items: [mk(1, 'model')] },
    { id: 'tool', name: '工具应用', short: '工具', desc: 'd', pageNo: '03', pageFile: 'p03-tool.html', items: [mk(2, 'tool')] },
  ]
  const items = sections.flatMap((s) => s.items)
  const report = {
    issueNo: 1, generatedAt: new Date(now).toISOString(), nowMs: now,
    since: new Date(now - 36 * 3600_000).toISOString(), windowHours: 36, windowLabel: '11-30 — 12-01',
    tzLabel: 'UTC+8',
    counts: { items: items.length, sourcesOk: 1, sourcesTotal: 2, sourcesFailed: 1, crossSource: 0 },
    sections, pageCount: sections.length + 1,
    pageOf: new Map(sections.map((s) => [s.id, s.pageNo])),
    lead: items[0],
    sources: [
      { id: 'fx', name: 'Fixture Source', sectionName: '模型发布', ok: true, count: 2, error: null },
      { id: 'fx2', name: 'Broken Source', sectionName: '工具应用', ok: false, count: null, error: 'timeout' },
    ],
  }
  return { report, sections }
}

function writeFixture(dir, report, sections) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.html'), renderIndex(report), 'utf8')
  for (const s of sections) writeFileSync(join(dir, s.pageFile), renderSection(report, s), 'utf8')
  writeFileSync(join(dir, 'items.json'), JSON.stringify({
    issueNo: report.issueNo, generatedAt: report.generatedAt, windowHours: 36, counts: report.counts,
    sections: sections.map((s) => ({
      id: s.id, name: s.name, pageFile: s.pageFile,
      items: s.items.map((it) => ({
        title: it.title, zhTitle: it.zhTitle, summary: it.summaryZh, url: it.url,
        sourceId: it.sourceId, sourceName: it.sourceName, lang: it.lang,
        publishedAt: it.publishedAt,
        also: it.also, fallback: null,
      })),
    })),
    filtered: report.filtered ?? [],
    sources: report.sources,
  }, null, 2), 'utf8')
}

/**
 * 反向验证：好树必须过；每个凿洞必须被抓。
 * 返回 { ok, lines }。
 */
export function selftest() {
  const root = join(tmpdir(), `ai-daily-selftest-${process.pid}-${Date.now()}`)
  const lines = []
  const good = join(root, 'good')
  const { report, sections } = makeGoodFixture()
  writeFixture(good, report, sections)

  // ── 第 0 条断言：好数据放行 ──
  const base = checkDaily(good)
  lines.push(`[${base.ok ? 'PASS' : 'FAIL'}] 好数据放行（${base.total - base.failed}/${base.total}）`)
  if (!base.ok) {
    for (const r of base.rows.filter((x) => !x.ok)) lines.push(`      ↳ ${r.name} — ${r.detail}`)
  }

  // ── 凿洞：每个都必须被抓 ──
  const holes = [
    {
      name: '台账缺失 → 判死',
      apply: (d) => rmSync(join(d, 'items.json')),
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('台账存在') && !x.ok),
    },
    {
      name: '详情页缺失 → 判死',
      apply: (d) => rmSync(join(d, 'p02-model.html')),
      expect: (r) => !r.ok,
    },
    {
      name: '页面上多一条台账外的链接 → 抓到',
      apply: (d) => {
        const p = join(d, 'p03-tool.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace('</article>', '<a href="https://evil.example/x">x</a></article>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('链接可溯源') && !x.ok),
    },
    {
      name: '条目在页面上被删 → 抓到（漏）',
      apply: (d) => {
        const p = join(d, 'p02-model.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace(/https:\/\/example\.com\/1/g, 'https://example.com/gone'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('条目不漏') && !x.ok),
    },
    {
      name: '同一条落进两个版 → 抓到（跨页重复）',
      apply: (d) => {
        // 把 p02 的那条 entry 整块塞进 p03 —— 同一条新闻出现在两个版
        const src = join(d, 'p02-model.html')
        const dst = join(d, 'p03-tool.html')
        const html = readFileSync(src, 'utf8')
        const m = /<article class="entry">[\s\S]*?<\/article>/.exec(html)
        if (!m) throw new Error('夹具形状变了：找不到 entry 块')
        writeFileSync(dst, readFileSync(dst, 'utf8').replace(
          '<a class="backlink"',
          m[0] + '\n<a class="backlink"',
        ), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('条目不跨页重复') && !x.ok),
    },
    {
      name: '数字卡被改 → 抓到',
      apply: (d) => {
        const p = join(d, 'index.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace(/class="num">2</, 'class="num">99</'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('卡片①') && !x.ok),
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
      name: '失败信源被写成 0 条 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const j = JSON.parse(readFileSync(p, 'utf8'))
        j.sources[1].count = 0
        writeFileSync(p, JSON.stringify(j, null, 2), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('失败信源计数为 null') && !x.ok),
    },
    {
      name: '头版漏索引某个详情页 → 抓到',
      apply: (d) => {
        const p = join(d, 'index.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace(/href="p03-tool\.html"/g, 'href="#"'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('头版索引到 p03-tool.html') && !x.ok),
    },
    {
      name: '摘要超长（贴了全文）→ 抓到',
      apply: (d) => {
        const p = join(d, 'p02-model.html')
        const long = '整'.repeat(200)
        writeFileSync(p, readFileSync(p, 'utf8').replace(/<p class="sum">[\s\S]*?<\/p>/, `<p class="sum">${long}</p>`), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('摘要在长度上限内') && !x.ok),
    },
    {
      name: '文本块里出现全角弯引号 → 抓到',
      apply: (d) => {
        const p = join(d, 'p02-model.html')
        writeFileSync(p, readFileSync(p, 'utf8').replace('<h3>夹具标题 1</h3>', '<h3>夹具标题 1’s</h3>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('全角弯引号') && !x.ok),
    },
    {
      name: '被过滤的条目出现在页面上 → 抓到',
      apply: (d) => {
        const p = join(d, 'items.json')
        const j = JSON.parse(readFileSync(p, 'utf8'))
        j.filtered = [{ id: 'x', title: '不该出现', url: 'https://example.com/filtered', sourceId: 'fx', sourceName: 'Fixture Source', reason: 'not-ai' }]
        writeFileSync(p, JSON.stringify(j, null, 2), 'utf8')
        const q = join(d, 'p03-tool.html')
        writeFileSync(q, readFileSync(q, 'utf8').replace('</article>', '<a href="https://example.com/filtered">x</a></article>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('被过滤的条目未出现在页面上') && !x.ok),
    },
    {
      name: '摘要写成信源视角（内容围绕…）→ 抓到',
      apply: (d) => {
        const p = join(d, 'p02-model.html')
        writeFileSync(p, readFileSync(p, 'utf8')
          .replace(/<p class="sum">[\s\S]*?<\/p>/, '<p class="sum">内容围绕夹具标题 1 展开。</p>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('摘要是资讯本身') && !x.ok),
    },
    {
      name: '摘要写成抓取元信息（当前 1 分 0 评论）→ 抓到',
      apply: (d) => {
        const p = join(d, 'p02-model.html')
        writeFileSync(p, readFileSync(p, 'utf8')
          .replace(/<p class="sum">[\s\S]*?<\/p>/, '<p class="sum">该项目每月提供 100 个测试，当前 1 分 0 评论。</p>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('摘要是资讯本身') && !x.ok),
    },
    {
      name: '摘要写成议程描述（议题为…）→ 抓到',
      apply: (d) => {
        const p = join(d, 'p02-model.html')
        writeFileSync(p, readFileSync(p, 'utf8')
          .replace(/<p class="sum">[\s\S]*?<\/p>/, '<p class="sum">议题为智能体系统的风险归因与防御。</p>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('摘要是资讯本身') && !x.ok),
    },
    {
      name: '头版导语写成信源视角（本文介绍…）→ 抓到',
      apply: (d) => {
        const p = join(d, 'index.html')
        writeFileSync(p, readFileSync(p, 'utf8')
          .replace(/<div class="ledebrief">([\s\S]*?)<\/div>/, '<div class="ledebrief"><p>本文介绍了夹具标题 1 的要点。</p></div>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('头版导语') && !x.ok),
    },
    {
      name: '元信息行印社区热度（HN 11 分 2 评论）→ 抓到',
      apply: (d) => {
        // 摘要干净了，但分数/评论数回到元信息行——版面仍是「抓取视角」。
        const p = join(d, 'p02-model.html')
        writeFileSync(p, readFileSync(p, 'utf8')
          .replace(/<div class="src">/, '<div class="src"><span>· HN 11 分 2 评论</span>'), 'utf8')
      },
      expect: (r) => !r.ok && r.rows.some((x) => x.name.includes('版面不印社区热度') && !x.ok),
    },
  ]

  for (const h of holes) {
    const d = join(root, 'hole-' + holes.indexOf(h))
    writeFixture(d, report, sections)
    h.apply(d)
    const r = checkDaily(d)
    const caught = h.expect(r)
    lines.push(`[${caught ? 'PASS' : 'FAIL'}] 凿洞被抓：${h.name}`)
    if (!caught) {
      for (const x of r.rows.filter((z) => !z.ok).slice(0, 3)) lines.push(`      ↳ 未报出：${x.name} — ${x.detail}`)
    }
  }

  // ── 反向验证之二：**不该误报的场景也必须过** ──
  //
  // 回归：2026-12-01 摘要长度判据按**序号**把页面摘要和台账条目配对，
  // 而有些条目**没有摘要段**（HN 的分数移到 meta 之后，摘要为空就不渲染
  // <p class="sum">）→ 序号错位 → 拿 A 条的摘要去量 B 条的上限 → 误报红。
  // 判据改成按 URL 配对之后，这类页面必须仍然全绿。
  {
    const d = join(root, 'nofalse-positive')
    writeFixture(d, report, sections)
    const p = join(d, 'p02-model.html')
    // 删掉第一条的摘要段（模拟「这条没有摘要」）
    writeFileSync(p, readFileSync(p, 'utf8').replace(/<p class="sum">[\s\S]*?<\/p>\n?/, ''), 'utf8')
    const r = checkDaily(d)
    lines.push(`[${r.ok ? 'PASS' : 'FAIL'}] 不该误报：条目没有摘要段时门禁仍全绿`)
    if (!r.ok) {
      for (const x of r.rows.filter((z) => !z.ok).slice(0, 3)) lines.push(`      ↳ 误报：${x.name} — ${x.detail}`)
    }
  }

  // ── 反向验证之三：**信源视角判据不许误杀正经摘要** ──
  //
  // 这条判据抓的是「主语是载体（文章/内容/报道）」的句子。但很多正经摘要里
  // 也会出现「介绍」「聚焦」「讨论」这些词——主语是**公司/产品/事件**。
  // 判据要是把这些也判成信源视角，就是把好数据扔了（门禁变红 → 产线停摆）。
  {
    const d = join(root, 'meta-no-false-positive')
    const { report: r2, sections: s2 } = makeGoodFixture()
    // 给夹具条目换上「含 介绍/聚焦/讨论 但主语是公司或事件」的正经摘要
    const legit = [
      'OpenAI 介绍了新一代推理模型，重点提升长上下文表现。',
      'Anthropic 发布 Claude 新版，聚焦编码任务的稳定性。',
      '论文讨论了稀疏注意力在小模型上的效果。',
      // 「标题为」出现在句中时是在讲事实，不该被判成议程描述。
      'Anthropic 发布新模型，标题为 Claude Opus，正文讨论了长上下文表现。',
    ]
    s2[0].items[0].summaryZh = legit[0]
    s2[1].items[0].summaryZh = legit[1]
    s2[1].items[0].title = 'Paper about sparse attention'
    s2[1].items[0].zhTitle = '稀疏注意力论文'
    s2[1].items[0].summaryZh = legit[2]
    writeFixture(d, r2, s2)
    const r = checkDaily(d)
    lines.push(`[${r.ok ? 'PASS' : 'FAIL'}] 不该误报：正经摘要（主语是公司/产品/事件）不被判成信源视角`)
    if (!r.ok) {
      for (const x of r.rows.filter((z) => !z.ok).slice(0, 3)) lines.push(`      ↳ 误报：${x.name} — ${x.detail}`)
    }
  }

  rmSync(root, { recursive: true, force: true })
  const ok = lines.every((l) => !l.startsWith('[FAIL]'))
  return { ok, lines, passed: lines.filter((l) => l.startsWith('[PASS]')).length, total: lines.length }
}

// 直接跑本文件时执行反向验证。
if (process.argv[1] && process.argv[1].endsWith('check_daily.mjs')) {
  const r = selftest()
  for (const l of r.lines) console.log(l)
  console.log(`\n${r.passed}/${r.total} 通过`)
  process.exit(r.ok ? 0 : 1)
}

export { SECTIONS }
