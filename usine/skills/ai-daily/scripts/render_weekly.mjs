// render_weekly.mjs —— 周报版面：头版说「这周发生了什么」，各版说「这条线走到哪一步」。
//
// **和日报版面的区别不是装饰，是读法**：日报是条目流（今天发生了什么），
// 所以一版能排几十条；周报要归纳（这一周意味着什么），所以一版只放
// 2-3 条主线 + 每条的支撑报道。**不画「各版条目数」柱状图**——那条柱子
// 只说明我们抓了多少条，说明不了任何事；头版右栏改成「本周数字」，
// 每个数字都带出处、都能点回原文。
import { SECTIONS, sectionById } from './sources.mjs'
import { esc, fmtDate, fmtDateTime, editionOf, CSS } from './render.mjs'

const WEEKLY_CSS = `
.w-front{display:grid;grid-template-columns:minmax(0,1fr) 292px;gap:24px;align-items:start;
  padding:16px 0 10px;border-bottom:3px solid var(--rule)}
.w-front .badge{display:inline-block;background:var(--red);color:#fff;font-weight:800;
  font-size:12px;letter-spacing:.14em;padding:3px 9px;margin-bottom:8px}
.w-lead .kicker{font-size:13px;color:var(--ink-2);letter-spacing:.02em}
.w-lead h1{margin:6px 0 10px}
.w-lead .lede{font-size:17px;line-height:1.9;margin:0 0 10px;text-align:justify}
.w-lead .lede p{margin:0 0 9px}
.w-lead .lede p:first-child::first-letter{font-family:var(--serif);font-weight:900;
  font-size:44px;line-height:.9;float:left;padding:2px 6px 0 0;color:var(--red)}
.w-lead .meta{font-size:12.5px;color:var(--ink-3);border-top:1px solid var(--hair);
  padding-top:8px;margin-top:4px;line-height:1.7;word-break:break-all}
.w-rail .rt{font-family:var(--serif);font-weight:900;font-size:15px;letter-spacing:.12em;
  border-bottom:3px solid var(--rule);padding-bottom:5px;margin-bottom:2px}
.w-rail .num{padding:10px 0 9px;border-bottom:1px solid var(--hair)}
.w-rail .num .v{font-family:var(--serif);font-weight:900;font-size:31px;line-height:1;
  color:var(--red);letter-spacing:.01em}
.w-rail .num .v small{font-size:15px;color:var(--ink);font-weight:700;margin-left:3px}
.w-rail .num .l{font-size:12.5px;color:var(--ink-2);letter-spacing:.06em;margin-top:4px}
.w-rail .num .n{font-size:13px;line-height:1.62;margin-top:3px}
.w-rail .num .s{font-size:11.5px;color:var(--ink-3);margin-top:2px}
.w-briefs{margin:18px 0 4px}
.w-briefs h2,.w-trends h2{font-family:var(--serif);font-weight:900;font-size:24px;
  margin:0 0 10px;letter-spacing:.06em;border-bottom:3px solid var(--rule);padding-bottom:6px}
.w-briefs .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px 26px}
.w-brief{display:grid;grid-template-columns:26px 1fr;gap:8px;padding-bottom:12px;
  border-bottom:1px solid var(--hair)}
.w-brief .no{font-family:var(--serif);font-weight:900;color:var(--red);font-size:15px;padding-top:2px}
.w-brief h3{margin:0 0 4px;font-size:17.5px;line-height:1.45}
.w-brief p{margin:0;font-size:14px;line-height:1.78;color:var(--ink-2);text-align:justify}
.w-brief .src{font-size:11.5px;color:var(--ink-3);margin-top:5px}
.w-toc{margin:18px 0 4px;border-top:3px solid var(--rule);border-bottom:1px solid var(--hair)}
.w-toc .th{font-family:var(--serif);font-weight:900;font-size:15px;letter-spacing:.1em;padding:7px 0 5px}
.w-toc a{display:grid;grid-template-columns:38px 96px 1fr;gap:10px;align-items:baseline;
  padding:7px 0;border-top:1px solid var(--hair)}
.w-toc a:hover{background:var(--paper-2)}
.w-toc .no{font-family:var(--serif);font-weight:900;color:var(--red);font-size:14px}
.w-toc .sec{font-weight:800;font-size:14.5px;letter-spacing:.04em}
.w-toc .d{font-size:13px;color:var(--ink-2)}
.w-trends{margin:20px 0 6px}
.w-trend{padding:12px 0;border-bottom:1px solid var(--hair)}
.w-trend h3{margin:0 0 5px;font-size:19px}
.w-trend p{margin:0 0 6px;font-size:15px;line-height:1.86;text-align:justify}
.w-trend .basis{font-size:12px;color:var(--ink-3);line-height:1.7}
.w-note{margin:16px 0 8px;font-size:13px;line-height:1.8;color:var(--ink-2);
  border-left:4px solid var(--red);padding:8px 0 8px 12px;background:var(--paper-2)}
.w-sec-head{display:flex;justify-content:space-between;align-items:flex-end;
  gap:18px;padding:6px 0 10px;border-bottom:3px solid var(--rule);margin-bottom:14px}
.w-sec-head h2{margin:0;font-family:var(--serif);font-weight:900;font-size:44px;letter-spacing:.03em}
.w-sec-head .r{text-align:right;font-size:12.5px;color:var(--ink-2);line-height:1.7}
.w-thread{padding:14px 0 16px;border-bottom:1px solid var(--hair)}
.w-thread h3{margin:0 0 7px;font-family:var(--serif);font-weight:900;font-size:27px;line-height:1.25}
.w-thread .txt{font-size:16px;line-height:1.92;text-align:justify;margin:0 0 9px}
.w-thread .basis{font-size:12.5px;color:var(--ink-3);line-height:1.8}
.w-thread .basis a{color:var(--ink-2);border-bottom:1px dotted var(--ink-3)}
.w-thread .basis a:hover{color:var(--red);border-color:var(--red)}
.w-empty{padding:14px 0;color:var(--ink-2);font-size:14px}
.w-rest{margin:18px 0 6px;border-top:3px solid var(--rule);padding-top:8px}
.w-rest .rh{font-family:var(--serif);font-weight:900;font-size:14px;letter-spacing:.08em;margin-bottom:6px}
.w-rest .grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 26px}
.w-rest .it{font-size:12.5px;line-height:1.75;color:var(--ink-2);display:flex;gap:8px}
.w-rest .it a{color:var(--ink);border-bottom:1px dotted var(--hair)}
.w-rest .it a:hover{color:var(--red);border-color:var(--red)}
.w-rest .it .s{color:var(--ink-3);white-space:nowrap;font-size:11.5px;padding-top:1px}
@media (max-width:860px){.w-rest .grid{grid-template-columns:1fr}}
@media (max-width:860px){
  .w-front{grid-template-columns:1fr}
  .w-briefs .grid{grid-template-columns:1fr}
}
`

function pageShell(title, body, edition) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(edition.name)} —— 一周的 AI 行业主线、头条、要闻、脉络与数字，每条都带原文链接与数字对账">
<style>${CSS}${WEEKLY_CSS}</style>
</head>
<body>
<div class="sheet">
${body}
</div>
</body>
</html>`
}

function topbar(report) {
  const d = fmtDate(report.generatedAt, { year: 'numeric', month: 'long', day: 'numeric' })
  const wd = fmtDate(report.generatedAt, { weekday: 'long' })
  return `<div class="topbar">
  <div>${esc(d)} · ${esc(wd)}</div>
  <div class="mid">${esc(editionOf(report).mid)}</div>
  <div class="r">第 ${report.issueNo} 期 · 本期 ${report.pageCount} 版</div>
</div>`
}

function masthead(report) {
  const bars = Array.from({ length: 9 }, () => '<i></i>').join('')
  return `<div class="masthead">
  <div>
    <h1>${esc(editionOf(report).name)}</h1>
    <div class="en">ARTIFICIAL INTELLIGENCE <em>${esc(editionOf(report).en)}</em></div>
  </div>
  <div class="flag">
    <div class="bars">${bars}</div>
    <div class="word">${esc(editionOf(report).word)}</div>
    <div class="sub">${esc(editionOf(report).sub)}</div>
  </div>
</div>`
}

function blackband(report) {
  const c = report.counts
  return `<div class="blackband">
  <div class="win">${esc(report.windowLabel)}</div>
  <div class="tags">${esc(SECTIONS.map((s) => s.short).join(' · '))}</div>
  <div class="stats">收录 <b>${c.items}</b> 条 · 成稿 <b>${c.stories ?? 0}</b> 条 · 信源 <b>${c.sourcesOk}</b>/${c.sourcesTotal} 家</div>
</div>`
}

/** 条目的显示标题。 */
function titleOf(it) {
  return it.zhTitle ?? it.title
}

/** 引用条目的行内出处：标题（来源，时间）+ 链接。 */
function cite(it) {
  return `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(titleOf(it))}</a>（${esc(it.sourceName)}，${esc(fmtDateTime(it.publishedAt))}）`
}

function leadBlock(report, byId) {
  const w = report.weekly
  const lead = byId.get(w.lead?.items?.[0])
  if (!w.lead || !lead) {
    return `<div class="w-lead"><span class="badge">本周头条</span>
      <p class="lede">本期头条没有通过数字对账，按纪律留白——不拿一条没核实过的稿子占头版。</p></div>`
  }
  const others = (w.lead.items ?? []).slice(1).map((id) => byId.get(id)).filter(Boolean)
  return `<div class="w-lead">
  <span class="badge">本周头条</span>
  <div class="kicker">${esc(lead.sectionName ?? '')} · ${esc(lead.sourceName)}</div>
  <h1 class="leadhead${/[\u3400-\u9fff]/.test(titleOf(lead)) && titleOf(lead).length > 17 ? ' long' : ''}">${esc(titleOf(lead))}</h1>
  <div class="lede">${w.lead.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
  <div class="meta">${others.length ? `相关报道：${others.map(cite).join('；')}<br>` : ''}原文标题：${esc(lead.title)}<br>原文链接：<a href="${esc(lead.url)}" target="_blank" rel="noopener">${esc(lead.url)}</a></div>
</div>`
}

function numberRail(report, byId) {
  const nums = report.weekly.numbers ?? []
  if (!nums.length) {
    return `<div class="w-rail"><div class="rt">本周数字</div><div class="w-empty">本周没有通过数字对账的数字卡片。</div></div>`
  }
  return `<div class="w-rail">
  <div class="rt">本周数字</div>
  ${nums.map((x) => {
    const it = byId.get(x.items?.[0])
    return `<div class="num">
    <div class="v">${esc(x.value)}</div>
    <div class="l">${esc(x.label)}</div>
    <div class="n">${esc(x.text)}</div>
    ${it ? `<div class="s">${esc(it.sourceName)} · <a href="${esc(it.url)}" target="_blank" rel="noopener">原文</a></div>` : ''}
  </div>`
  }).join('')}
</div>`
}

function briefsBlock(report, byId) {
  const list = report.weekly.briefs ?? []
  if (!list.length) return ''
  return `<div class="w-briefs">
  <h2>本周要闻</h2>
  <div class="grid">
  ${list.map((b, i) => {
    const it = byId.get(b.items?.[0])
    return `<div class="w-brief">
    <div class="no">${String(i + 1).padStart(2, '0')}</div>
    <div>
      <h3>${esc(b.headline)}</h3>
      <p>${esc(b.text)}</p>
      ${it ? `<div class="src">${esc(it.sourceName)} · ${esc(fmtDateTime(it.publishedAt))} · <a href="${esc(it.url)}" target="_blank" rel="noopener">原文</a></div>` : ''}
    </div>
  </div>`
  }).join('')}
  </div>
</div>`
}

function trendsBlock(report, byId) {
  const list = report.weekly.trends ?? []
  if (!list.length) return ''
  return `<div class="w-trends">
  <h2>本周脉络</h2>
  ${list.map((t) => {
    const items = (t.items ?? []).map((id) => byId.get(id)).filter(Boolean)
    return `<div class="w-trend">
    <h3>${esc(t.title)}</h3>
    <p>${esc(t.text)}</p>
    <div class="basis">依据：${items.map(cite).join('；')}</div>
  </div>`
  }).join('')}
</div>`
}

/** 本版目录：六条链接，每条带主线数与第一条主线的标题（导航，不是条目清单）。 */
function tocBlock(report) {
  const w = report.weekly.sections ?? {}
  return `<div class="w-toc">
  <div class="th">本版目录</div>
  ${report.sections.map((s) => {
    const sec = w[s.id] ?? {}
    const first = sec.threads?.[0]?.title ?? '本期未成稿'
    const n = sec.threads?.length ?? 0
    return `<a href="${esc(s.pageFile)}">
    <span class="no">${esc(s.pageNo)}</span>
    <span class="sec">${esc(s.name)}</span>
    <span class="d">${n} 条主线 · ${esc(first)}（本版收录 ${s.items.length} 条）</span>
  </a>`
  }).join('')}
</div>`
}

function sourceLedger(report) {
  const rows = report.sources.map((s) => `<tr>
    <td>${esc(s.name)}</td>
    <td>${esc(s.sectionName)}</td>
    <td class="${s.ok ? 'ok' : 'bad'}">${s.ok ? `${s.count} 条` : `失败：${esc(s.error ?? '未知')}`}</td>
    <td class="${s.ok ? 'ok' : 'bad'}">${s.ok ? (s.kept ?? 0) + ' 条' : '—'}</td>
  </tr>`).join('\n')
  const filtered = report.counts?.filtered ?? 0
  const filteredNote = filtered
    ? `<p class="filt">相关性闸：本窗口内另有 <b>${filtered}</b> 条与 AI 无关或属垃圾条目未予收录（明细见 items.json 的 filtered 段）。</p>`
    : ''
  return `<div class="srclist">
  <h3>信源台账</h3>
  <table>
    <thead><tr><th>信源</th><th>默认栏目</th><th>抓取</th><th>收录</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${filteredNote}
</div>`
}

function noteBlock(report) {
  const c = report.counts
  const w = report.weekly
  const dropped = w.dropped?.length ? `本期有 ${w.dropped.length} 块内容未通过数字对账或口径检查，已丢弃而非修补。` : ''
  return `<div class="w-note">
  <b>本期怎么来的：</b>窗口 ${esc(report.windowLabel)}，抓回 ${c.fetched ?? c.items} 条、相关性与去重后 ${c.items} 条，其中 ${c.selected ?? 0} 条进入候选池，成稿 ${c.stories ?? 0} 条，其余留在 <code>items.json</code> 台账里。成稿只做归纳，不补事实；每段文字里的数字都与所引条目的原文逐字对过账，对不上的段落直接丢弃。${dropped}
  </div>`
}

function footerBlock(report) {
  return `<footer>
  <div>${esc(editionOf(report).name)} · 第 ${report.issueNo} 期 · 生成于 ${esc(fmtDateTime(report.generatedAt))}（${esc(report.tzLabel)}）</div>
  <div>全部内容均带原文链接；归纳文字的数字已对账，未对账者退回条目本身。</div>
</footer>`
}

/** 头版。 */
export function renderWeeklyIndex(report) {
  const byId = new Map()
  for (const s of report.sections) for (const it of s.items) byId.set(it.id, it)
  const body = [
    topbar(report),
    '<div class="rule-heavy"></div>',
    masthead(report),
    '<div class="rule-double"></div>',
    blackband(report),
    `<div class="w-front">${leadBlock(report, byId)}${numberRail(report, byId)}</div>`,
    briefsBlock(report, byId),
    trendsBlock(report, byId),
    tocBlock(report),
    noteBlock(report),
    sourceLedger(report),
    footerBlock(report),
  ].join('\n')
  return pageShell(
    `${editionOf(report).name} · 第 ${report.issueNo} 期（${fmtDate(report.generatedAt, { year: 'numeric', month: 'long', day: 'numeric' })}）`,
    body, editionOf(report))
}

/** 栏目版：主线 + 支撑报道。 */
export function renderWeeklySection(report, section) {
  const byId = new Map()
  for (const it of section.items) byId.set(it.id, it)
  const secWeekly = report.weekly.sections?.[section.id] ?? { threads: [] }
  const threads = secWeekly.threads ?? []
  const covered = new Set(threads.flatMap((t) => t.items))
  const rest = section.items.filter((it) => !covered.has(it.id))

  const threadHtml = threads.map((t) => {
    const items = (t.items ?? []).map((id) => byId.get(id)).filter(Boolean)
    return `<div class="w-thread">
    <h3>${esc(t.title)}</h3>
    <p class="txt">${esc(t.text)}</p>
    <div class="basis">支撑报道：${items.map(cite).join('；')}</div>
  </div>`
  }).join('\n')

  const empty = `<div class="w-empty">本版这周没有通过数字对账的主线，按纪律留白——不成稿比拿清单凑数诚实。本版收录 ${section.items.length} 条，见台账。</div>`

  const body = [
    topbar(report),
    '<div class="rule-heavy"></div>',
    `<div class="w-sec-head">
  <h2>${esc(section.name)}</h2>
  <div class="r">${esc(section.pageNo)} 版 · 成稿 ${covered.size} 条 / 收录 ${section.items.length} 条<br>${esc(section.desc)}</div>
</div>`,
    threadHtml || empty,
    rest.length
      ? `<div class="w-rest">
  <div class="rh">本版其余 ${rest.length} 条（未成稿，仅索引）</div>
  <div class="grid">
  ${rest.map((it) => `<div class="it"><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(titleOf(it))}</a><span class="s">${esc(it.sourceName)}</span></div>`).join('')}
  </div>
</div>`
      : '',
    '<a class="backlink" href="index.html">← 回到头版</a>',
    footerBlock(report),
  ].join('\n')
  return pageShell(`${section.name} · ${editionOf(report).name} 第 ${report.issueNo} 期`, body, editionOf(report))
}

/** 给门禁用：周报页面里应该出现的条目 id 集合（按版）。 */
export function citedBySection(report) {
  const map = new Map()
  for (const s of report.sections) {
    const sec = report.weekly.sections?.[s.id] ?? {}
    const ids = new Set()
    for (const t of sec.threads ?? []) for (const id of t.items ?? []) ids.add(id)
    map.set(s.id, ids)
  }
  return map
}

export { sectionById }
