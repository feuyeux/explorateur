// render.mjs —— 报纸版式渲染（头版导览 + 各版详情）
//
// 版式照参考图（米兰周报）搭，栏目内容换成 AI 日报：
//
//   顶栏    日期 · 星期 ｜ 中间斜体衬线报眼 ｜ 期号 · 本期 N 版
//   报头    巨号衬线「AI 日报」+ 右侧条码块 + 英文报眼
//   黑带    时间窗 · 关键词 · 三项统计
//   头版    头条标签 + 引题 + 巨号引言式标题 + 署名 + 正文段 ｜ 右栏：脚本生成的 SVG 数据图
//   金句    红色斜体一行 + 灰色小注
//   翻页看点 页码 + 栏目 + 一句话摘要（指向各版详情页）
//   底部    三张「今日三个数字」卡（大字 + 徽标 + 小注）
//
// **图不许用 AI 生成**：头版右栏那张图是本文件按**真实条目**算出来的 SVG
// （六个版面的条目数），脚本生成 → 可复现、可 diff、数字不臆造。
//
// **正文不许编**：所有文字来自抓取结果或 LLM 改写（且 LLM 数字已对账）。
// 缺字段就留白，不填「待补」。
import { SECTIONS, sectionById } from './sources.mjs'
import { displaySummary } from './content.mjs'

const TZ = 'Asia/Shanghai'

/**
 * 版别词表：日报与周报**共用一套版式**，只换称呼与时间尺度。
 *
 * 为什么把称呼收进一张表：报头、页脚、页面 title、头条徽标、数字卡各写一份
 * 「AI 日报」时，加周报版就得满文件找字符串——漏一处，周报的版面上就会出现
 * 「AI 日报」的报头，而门禁只管一致、不管这个。表里一处改，全站跟着改。
 */
const EDITIONS = {
  daily: {
    id: 'daily', name: 'AI 日报', en: 'Daily', mid: 'AI · Daily',
    word: 'MODEL\u00a0DAILY', sub: 'Daily', badge: '今日头条',
    collect: '今日收录', desc: '每日全量导览与详情',
  },
  weekly: {
    id: 'weekly', name: 'AI 周报', en: 'Weekly', mid: 'AI · Weekly',
    word: 'MODEL\u00a0WEEKLY', sub: 'Weekly', badge: '本周头条',
    collect: '本周收录', desc: '每周全量导览与详情',
  },
}

/** 取版别词表；缺省按日报（老的 report 对象不带 edition 也能渲染）。 */
export function editionOf(report) {
  return EDITIONS[report?.edition] ?? EDITIONS.daily
}

// ────────────────────────────────────────────── 小工具

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/**
 * 摘要的**展示**上限：中文 120 字，英文 240 字符。
 *
 * **为什么要截**：中文媒体的 RSS description 常常是**整篇正文**
 * （实测 2026-12-01 雷峰网一条 3000+ 字）。整段贴上去，详情页就成了文章全文，
 * 版面被一两条撑爆（p04 详情页实测高 15742px，一半是全文）。
 * 日报详情页该是「一句话摘要 + 原文链接」，原文留给原文。
 */
export function clip(text, lang = 'en') {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  const max = lang === 'zh' ? 120 : 240
  if (s.length <= max) return s
  return s.slice(0, max).replace(/\s+\S*$/, '') + '…'
}

/** 北京时区的日期字符串。 */
export function fmtDate(d, opts = {}) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, ...opts }).format(d instanceof Date ? d : new Date(d))
}

export function fmtDateTime(iso) {
  if (!iso) return '时间未知'
  return fmtDate(iso, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

/** 相对时间（几小时前）。 */
export function ago(iso, now = Date.now()) {
  if (!iso) return '时间未知'
  const h = (now - Date.parse(iso)) / 3600_000
  if (h < 0) return '刚刚'
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} 分钟前`
  if (h < 24) return `${Math.round(h)} 小时前`
  return `${Math.round(h / 24)} 天前`
}

/** 标题显示：中文优先，无中文改写则退回原题并标注。 */
export function displayTitle(item) {
  if (item.zhTitle) return item.zhTitle
  return item.title
}

/** 标题的显示宽度（中文 1 格、拉丁字母/数字/标点约 0.55 格）。 */
function displayCells(text) {
  return [...String(text ?? '')].reduce(
    (n, ch) => n + (/[\u3400-\u9fff\uf900-\ufaff]/.test(ch) ? 1 : 0.55), 0)
}

/** 头版头条是否要降字号：超过 17 格在满字号下会断出孤字。 */
function isWideHeadline(title) {
  return displayCells(title) > 17
}

function hasChinese(s) {
  return /[一-鿿]/.test(String(s ?? ''))
}

// ────────────────────────────────────────────── 样式

export const CSS = `
:root{
  --paper:#f2efe6; --paper-2:#fbf9f4; --ink:#17161a; --ink-2:#4a4741; --ink-3:#7d786e;
  --red:#b3131e; --red-2:#8d0f18; --rule:#17161a; --hair:#cfcabd;
  --serif:"Noto Serif SC","Source Han Serif SC","Songti SC","SimSun","STSong",serif;
  --sans:"Microsoft YaHei","Noto Sans SC","PingFang SC","Hiragino Sans GB",sans-serif;
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);font-family:var(--sans);
  font-size:15px;line-height:1.62;font-feature-settings:"tnum" 1}
.sheet{max-width:1180px;margin:0 auto;padding:10px 14px 26px;background:var(--paper)}
a{color:inherit;text-decoration:none}
a:hover{color:var(--red)}
.rule-heavy{height:5px;background:var(--rule)}
.rule-double{border-top:3px solid var(--rule);border-bottom:1px solid var(--rule);height:7px}
.rule-hair{border-top:1px solid var(--hair)}

/* ── 顶栏 ── */
.topbar{display:flex;justify-content:space-between;align-items:baseline;gap:12px;
  padding:5px 2px 7px;font-size:12.5px;color:var(--ink-2);letter-spacing:.02em}
.topbar .mid{font-family:var(--serif);font-style:italic;font-size:15px;color:var(--ink);
  letter-spacing:.06em}
.topbar .r{text-align:right}

/* ── 报头 ── */
.masthead{display:flex;justify-content:space-between;align-items:flex-end;gap:18px;padding:12px 2px 10px}
.masthead h1{margin:0;font-family:var(--serif);font-weight:900;font-size:clamp(52px,9.2vw,104px);
  line-height:.92;letter-spacing:.04em}
.masthead .en{font-family:var(--serif);font-weight:800;letter-spacing:.16em;font-size:clamp(13px,1.5vw,19px);
  color:var(--ink);margin-top:9px}
.masthead .en em{color:var(--red);font-style:italic;letter-spacing:.05em}
.flag{display:flex;flex-direction:column;align-items:center;gap:6px;padding-bottom:6px}
.flag .bars{display:flex;gap:4px;height:46px;align-items:flex-end}
.flag .bars i{display:block;width:7px;background:var(--red);height:100%}
.flag .bars i:nth-child(2n){background:var(--ink)}
.flag .bars i:nth-child(3n){height:72%}
.flag .word{font-family:var(--serif);font-weight:900;letter-spacing:.2em;font-size:19px}
.flag .sub{font-family:var(--serif);font-style:italic;font-weight:700;color:var(--red);font-size:17px}

/* ── 黑带 ── */
.blackband{background:var(--ink);color:#f7f4ec;display:flex;align-items:center;gap:18px;
  flex-wrap:wrap;padding:7px 14px;font-size:13px;margin-top:2px}
.blackband .win{font-family:var(--serif);font-weight:800;letter-spacing:.04em;font-size:15px}
.blackband .tags{color:#cfc9ba;flex:1;min-width:200px}
.blackband .stats{font-family:var(--serif);letter-spacing:.02em;font-weight:700}
.blackband .stats b{color:#fff;font-weight:900}

/* ── 头版主体 ── */
.front{display:grid;grid-template-columns:1.55fr 1fr;gap:22px;padding:16px 2px 6px}
.badge{display:inline-block;background:var(--red);color:#fff;font-family:var(--serif);font-weight:900;
  font-size:14px;padding:3px 11px;letter-spacing:.14em}
.kicker{font-size:13px;color:var(--ink-2);margin:11px 0 2px;letter-spacing:.03em}
.kicker b{color:var(--red)}
.leadhead{font-family:var(--serif);font-weight:900;font-size:clamp(30px,4.4vw,50px);line-height:1.14;
  margin:6px 0 4px;letter-spacing:.01em;text-wrap:balance}
/* 长标题降一档：满字号下「阿里开源Qwen4-35B-A3B MoE 模型」会把「模型」挤成独行，
   头版最显眼的一行挂个孤字，读者第一眼看到的是排版的失手。按显示宽度分档，
   不是按字符数——中文一个字占一个格、拉丁字母约半个格。 */
.leadhead.long{font-size:clamp(26px,3.5vw,38px)}
.byline{font-family:var(--serif);font-style:italic;font-size:14.5px;color:var(--ink-2);
  padding-bottom:9px;border-bottom:1px solid var(--hair);margin-bottom:11px}
.ledebrief{font-size:16px;line-height:1.78;margin:0 0 12px;text-align:justify}
.ledebrief p{margin:0 0 9px}
.leadmeta{font-size:12.5px;color:var(--ink-3);border-top:1px solid var(--hair);padding-top:8px}
.leadmeta a{color:var(--red);border-bottom:1px solid rgba(179,19,30,.35)}
.figure{border:1px solid var(--hair);background:var(--paper-2);padding:8px}
.figure svg{display:block;width:100%;height:auto}
.figure .cap{font-size:12px;color:var(--ink-3);padding:7px 3px 2px;line-height:1.55}
.figure .cap b{color:var(--ink-2)}

/* ── 金句 ── */
.kickerline{border-top:3px solid var(--rule);border-bottom:1px solid var(--rule);margin:14px 2px 0;padding:11px 0}
.kickerline .q{font-family:var(--serif);font-style:italic;font-weight:800;color:var(--red);
  font-size:clamp(20px,2.6vw,29px);line-height:1.28}
.kickerline .note{font-size:12.5px;color:var(--ink-3);margin-top:5px}

/* ── 翻页看点 ── */
.toc-head{display:flex;justify-content:space-between;align-items:baseline;margin:16px 2px 6px}
.toc-head h2{margin:0;font-family:var(--serif);font-weight:900;font-size:22px;letter-spacing:.06em}
.toc-head .hint{font-size:12.5px;color:var(--ink-3)}
.toc{border-top:2px solid var(--rule)}
.toc a{display:grid;grid-template-columns:44px 96px 1fr;gap:10px;align-items:baseline;
  padding:9px 3px;border-bottom:1px solid var(--hair)}
.toc a:hover{background:rgba(179,19,30,.05)}
.toc .no{font-family:var(--serif);font-weight:900;color:var(--red);font-size:16px}
.toc .sec{font-family:var(--serif);font-weight:800;font-size:15px;letter-spacing:.04em}
.toc .desc{font-size:13.5px;color:var(--ink-2);line-height:1.55}
.toc .desc .n{color:var(--red);font-weight:700}

/* ── 底部数字卡 ── */
.board{display:grid;grid-template-columns:repeat(3,1fr);border-top:2px solid var(--rule);
  margin-top:16px;border-bottom:2px solid var(--rule)}
.board .cell{padding:12px 14px;border-right:1px solid var(--hair)}
.board .cell:last-child{border-right:none}
.board .lab{font-size:12px;color:var(--ink-3);letter-spacing:.1em}
.board .num{font-family:var(--serif);font-weight:900;font-size:clamp(34px,5.2vw,60px);line-height:1.02;margin:2px 0 3px}
.board .num small{font-size:.42em;font-weight:800;color:var(--ink-2);margin-left:4px}
.board .tag{display:inline-block;font-family:var(--serif);font-weight:800;font-size:11.5px;
  border:1px solid var(--rule);padding:1px 7px;margin-right:6px}
.board .tag.red{background:var(--red);color:#fff;border-color:var(--red)}
.board .note{font-size:12.5px;color:var(--ink-2);margin-top:5px;line-height:1.5}

/* ── 详情版 ── */
.sec-head{display:flex;justify-content:space-between;align-items:baseline;gap:14px;
  border-bottom:3px solid var(--rule);padding:9px 2px 7px;margin-bottom:4px}
.sec-head h2{margin:0;font-family:var(--serif);font-weight:900;font-size:clamp(26px,3.6vw,40px);letter-spacing:.04em}
.sec-head .r{font-size:12.5px;color:var(--ink-3);text-align:right}
.entry{padding:14px 2px;border-bottom:1px solid var(--hair)}
.entry .row1{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.entry .no{font-family:var(--serif);font-weight:900;color:var(--red);font-size:15px;min-width:30px}
.entry h3{margin:0;font-family:var(--serif);font-weight:800;font-size:19.5px;line-height:1.34;flex:1;min-width:240px}
.entry .sum{font-size:14.5px;color:var(--ink-2);margin:6px 0 0 40px;line-height:1.66}
.entry .src{font-size:12px;color:var(--ink-3);margin:6px 0 0 40px;display:flex;gap:8px;flex-wrap:wrap;align-items:baseline}
.entry .src a{color:var(--red)}
.entry .en{font-size:12px;color:var(--ink-3);margin:4px 0 0 40px;font-style:italic}
.entry .also{margin:6px 0 0 40px;font-size:12.5px;color:var(--ink-3)}
.entry .also a{color:var(--ink-2);border-bottom:1px solid var(--hair)}
.entry .also a:hover{color:var(--red)}
.backlink{display:inline-block;margin:12px 2px 0;font-size:13px;color:var(--red)}

/* ── 信源台账 ── */
.srclist{border-top:2px solid var(--rule);margin-top:20px;padding-top:10px}
.srclist h3{margin:0 0 8px;font-family:var(--serif);font-weight:900;font-size:17px}
.srclist table{width:100%;border-collapse:collapse;font-size:12.5px}
.srclist th,.srclist td{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid var(--hair);vertical-align:top}
.srclist th{color:var(--ink-3);font-weight:700;letter-spacing:.06em}
.srclist .bad{color:var(--red);font-weight:700}
.srclist .ok{color:var(--ink-2)}
.srclist .filt{margin:9px 0 0;font-size:12.5px;color:var(--ink-3);line-height:1.6}
.srclist .filt b{color:var(--red);font-weight:800}

footer{margin-top:18px;border-top:1px solid var(--hair);padding-top:9px;
  display:flex;justify-content:space-between;gap:12px;font-size:12px;color:var(--ink-3);flex-wrap:wrap}

@media (max-width:880px){
  .front{grid-template-columns:1fr}
  .board{grid-template-columns:1fr}
  .board .cell{border-right:none;border-bottom:1px solid var(--hair)}
  .board .cell:last-child{border-bottom:none}
  .toc a{grid-template-columns:38px 1fr;row-gap:2px}
  .toc .desc{grid-column:1 / -1}
}
`

// ────────────────────────────────────────────── 报头部件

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
  const tags = SECTIONS.map((s) => s.short).join(' · ')
  const c = report.counts
  return `<div class="blackband">
  <div class="win">${esc(report.windowLabel)}</div>
  <div class="tags">${esc(tags)}</div>
  <div class="stats">收录 <b>${c.items}</b> 条 · 信源 <b>${c.sourcesOk}</b>/${c.sourcesTotal} 家 · 跨源共振 <b>${c.crossSource}</b> 条</div>
</div>`
}

// ────────────────────────────────────────────── 头版右栏：真实数据图

/**
 * 版面分布图（SVG）。柱子高度 = 该版实际条目数，数字直接标在柱上。
 * **不画任何没有数据支撑的东西**：没有条目的栏目画 0 高度并标 0，不省略。
 */
export function sectionChart(sections) {
  const data = sections.map((s) => ({ name: s.short, n: s.items.length }))
  const max = Math.max(1, ...data.map((d) => d.n))
  const W = 420
  const H = 230
  const padL = 8
  const padB = 34
  const padT = 24
  const cw = (W - padL * 2) / data.length
  const bw = cw * 0.54
  const bars = data.map((d, i) => {
    const h = Math.round(((H - padB - padT) * d.n) / max)
    const x = padL + i * cw + (cw - bw) / 2
    const y = H - padB - h
    return `<g>
      <rect x="${x}" y="${y}" width="${bw}" height="${Math.max(h, 1)}" fill="${d.n ? '#b3131e' : '#cfcabd'}"></rect>
      <text x="${x + bw / 2}" y="${y - 6}" text-anchor="middle" font-size="15" font-weight="800" fill="#17161a" font-family="var(--serif)">${d.n}</text>
      <text x="${x + bw / 2}" y="${H - padB + 17}" text-anchor="middle" font-size="13" fill="#4a4741" font-family="var(--sans)">${esc(d.name)}</text>
    </g>`
  }).join('\n')
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="各版面条目数">
  <line x1="${padL}" y1="${H - padB}" x2="${W - padL}" y2="${H - padB}" stroke="#17161a" stroke-width="2"></line>
  ${bars}
</svg>`
}

function figureBlock(report) {
  return `<div class="figure">
  ${sectionChart(report.sections)}
  <div class="cap"><b>图注：</b>本期各版面条目数，按抓取结果统计（同一条被多家报道只计一条，见「跨源共振」）。生成于 ${esc(fmtDateTime(report.generatedAt))}。</div>
</div>`
}

// ────────────────────────────────────────────── 头版

function leadBlock(report) {
  const lead = report.lead
  if (!lead) {
    return `<div><span class="badge">${esc(editionOf(report).badge)}</span>
      <p class="ledebrief">本期窗口内没有取到可成稿的头条条目——如实留白，不填占位内容。</p></div>`
  }
  const paras = []
  // 导语与摘要**只显示一个**：两者说的是同一件事（导语就是基于标题+摘要写的），
  // 一起显示会把头版变成复读机（实测 2026-12-01：头版头条连着两段几乎一样的句子）。
  if (lead.lead) paras.push(`<p>${esc(lead.lead)}</p>`)
  else {
    // 导语不可用时退回**摘要**，摘要走 displaySummary（容器句不贴）。
    // displaySummary 为空 = 改写摘要与原始素材**都**不合格（信源视角 / 空素材），
    // 此时只留原题——**不退回原始 summary**：那正是容器句的出处。
    const sum = clip(displaySummary(lead), lead.lang)
    if (sum) paras.push(`<p>${esc(sum)}</p>`)
    else paras.push(`<p>${esc(lead.title)}</p>`)
  }
  const also = (lead.also ?? []).length
    ? ` ｜ 另有 <a href="${esc(lead.also[0].url)}" target="_blank" rel="noopener">${lead.also.length} 家报道</a>`
    : ''
  return `<div>
  <span class="badge">${esc(editionOf(report).badge)}</span>
  <div class="kicker">${esc(lead.sectionName)} · ${esc(lead.sourceName)} · ${esc(ago(lead.publishedAt, report.nowMs))}${also}</div>
  <h2 class="leadhead${isWideHeadline(displayTitle(lead)) ? ' long' : ''}">${esc(displayTitle(lead))}</h2>
  <div class="byline">—— ${esc(lead.sourceName)} · ${esc(fmtDateTime(lead.publishedAt))}</div>
  <div class="ledebrief">${paras.join('')}</div>
  <div class="leadmeta">原文标题：${esc(lead.title)}<br>原文链接：<a href="${esc(lead.url)}" target="_blank" rel="noopener">${esc(lead.url)}</a></div>
</div>`
}

function kickerline(report) {
  const lead = report.lead
  if (!lead) return ''
  const sec = sectionById(lead.section)
  const page = report.pageOf.get(lead.section)
  return `<div class="kickerline">
  <div class="q">${esc(displayTitle(lead))}</div>
  <div class="note">详见 ${esc(String(page ?? 2).padStart(2, '0'))} 版 · ${esc(sec?.name ?? '')} —— ${esc(lead.sourceName)}，${esc(fmtDateTime(lead.publishedAt))}。</div>
</div>`
}

function tocBlock(report) {
  const rows = report.sections.map((s) => {
    const top = s.items[0]
    const desc = top
      ? `<span class="n">${s.items.length}</span> 条 · ${esc(displayTitle(top))}`
      : '<span class="n">0</span> 条 · 本窗口内该栏目无新条目'
    return `<a href="${esc(s.pageFile)}">
    <span class="no">${esc(s.pageNo)}</span>
    <span class="sec">${esc(s.name)}</span>
    <span class="desc">${desc}</span>
  </a>`
  }).join('\n')
  return `<div class="toc-head">
  <h2>翻页看点</h2>
  <div class="hint">共 ${report.sections.length} 版 · 每版一条链接进详情</div>
</div>
<div class="toc">${rows}</div>`
}

function boardBlock(report) {
  const c = report.counts
  const cells = [
    { lab: editionOf(report).collect, num: c.items, unit: '条', tag: '实', red: true, note: `时间窗 ${esc(report.windowLabel)}内、去重后条目` },
    { lab: '信源在线', num: c.sourcesOk, unit: `/ ${c.sourcesTotal} 家`, tag: '源', red: false, note: c.sourcesFailed ? `${c.sourcesFailed} 家抓取失败（见下方台账）` : '全部信源抓取成功' },
    { lab: '跨源共振', num: c.crossSource, unit: '条', tag: '热', red: false, note: '两家以上同时报道的条目数' },
  ]
  return `<div class="board">${cells.map((x) => `<div class="cell">
    <div class="lab">${esc(x.lab)}</div>
    <div class="num">${x.num}<small>${esc(x.unit)}</small></div>
    <div><span class="tag${x.red ? ' red' : ''}">${esc(x.tag)}</span></div>
    <div class="note">${x.note}</div>
  </div>`).join('')}</div>`
}

function sourceLedger(report) {
  const rows = report.sources.map((s) => `<tr>
    <td>${esc(s.name)}</td>
    <td>${esc(s.sectionName)}</td>
    <td class="${s.ok ? 'ok' : 'bad'}">${s.ok ? `${s.count} 条` : `失败：${esc(s.error ?? '未知')}`}</td>
    <td class="${s.ok ? 'ok' : 'bad'}">${s.ok ? (s.kept ?? 0) + ' 条' : '—'}</td>
  </tr>`).join('\n')
  // 相关性闸的过滤数**必须显式写出来**：泛科技源（雷峰网 / InfoQ / HN 首页…）
  // 今天会送来车展、电池、基因、谜题日历这类与 AI 无关的稿子。
  // 静默丢弃 = 读者以为「今天没有这类新闻」，实际是「我们判它不相关」——两回事。
  const filtered = report.counts?.filtered ?? 0
  const filteredNote = filtered
    ? `<p class="filt">相关性闸：本窗口内另有 <b>${filtered}</b> 条与 AI 无关或属垃圾条目（泛科技源的非 AI 稿、路由别名、SEO 农场仓库）未予收录；明细见 items.json 的 filtered 段。</p>`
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

function footerBlock(report) {
  return `<footer>
  <div>${esc(editionOf(report).name)} · 第 ${report.issueNo} 期 · 生成于 ${esc(fmtDateTime(report.generatedAt))}（${esc(report.tzLabel)}）</div>
  <div>全部条目均带原文链接；LLM 改写已对账数字，未对账者退回原题。</div>
</footer>`
}

// ────────────────────────────────────────────── 页面组装

function pageShell(title, body, edition = EDITIONS.daily) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(edition.name)} —— 模型发布、论文研究、工具应用、开源生态、算力基建、政策安全的${esc(edition.desc)}">
<style>${CSS}</style>
</head>
<body>
<div class="sheet">
${body}
</div>
</body>
</html>`
}

/** 头版导览页。 */
export function renderIndex(report) {
  const body = [
    topbar(report),
    '<div class="rule-heavy"></div>',
    masthead(report),
    '<div class="rule-double"></div>',
    blackband(report),
    `<div class="front">${leadBlock(report)}${figureBlock(report)}</div>`,
    kickerline(report),
    tocBlock(report),
    boardBlock(report),
    sourceLedger(report),
    footerBlock(report),
  ].join('\n')
  return pageShell(`${editionOf(report).name} · 第 ${report.issueNo} 期（${fmtDate(report.generatedAt, { year: 'numeric', month: 'long', day: 'numeric' })}）`, body, editionOf(report))
}

/** 各版详情页。 */
export function renderSection(report, section) {
  const entries = section.items.map((it, i) => {
    const also = (it.also ?? []).length
      ? `<div class="also">跨源共振：${it.also.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.sourceName)}</a>`).join(' ｜ ')}</div>`
      : ''
    // **摘要口径由 content.mjs 的 displaySummary 统一决定**（改写后的中文摘要
    // → 原始素材 → 留白），渲染层不再自己挑。
    //
    // 为什么不能在这里直接用 `it.summaryZh || it.summary`：信源自带的 description
    // 常常是**容器句**（「内容为 XXX 相关分享」「报道聚焦 XXX」）——那是抓取动作的
    // 自我描述，不是「这条新闻讲了什么」。贴进版面，读者看到的就是工具的抓取总结。
    // 信源视角的摘要一律**留白**（该条只显示标题 + 原文链接），不拿容器句凑数。
    const sum = clip(displaySummary(it), it.lang)
    // **HN 的分数与评论数不进版面**。
    //
    // 为什么：它是**社区热度**，不是「这条新闻讲了什么」——属于抓取侧元信息。
    // 用户点名反感的那句「Show HN 项目每月提供 100 个新鲜对抗测试，当前 1 分 0 评论」
    // 就是这一类信息混进正文的样子；摘要改好了，但同样的数字留在元信息行，
    // 读者看到的仍是「工具抓到了什么、多少人点了赞」。
    //
    // 分数**仍留在台账**（items.json 的 meta 段）：那是机读数据，下游要用；
    // 只是不印在版面上。元信息行只保留「信源名 · 时间 · 原文链接」。
    return `<article class="entry">
  <div class="row1">
    <span class="no">${String(i + 1).padStart(2, '0')}</span>
    <h3>${esc(displayTitle(it))}</h3>
  </div>
  ${sum ? `<p class="sum">${esc(sum)}</p>` : ''}
  <div class="src">
    <span>${esc(it.sourceName)}</span>
    <span>${esc(fmtDateTime(it.publishedAt))}（${esc(ago(it.publishedAt, report.nowMs))}）</span>
    <a href="${esc(it.url)}" target="_blank" rel="noopener">原文链接</a>
    ${it.fallback ? `<span>（未改写：${esc(it.fallback)}）</span>` : ''}
  </div>
  <div class="en">原文标题：${esc(it.title)}</div>
  ${also}
</article>`
  }).join('\n')

  const body = [
    topbar(report),
    '<div class="rule-heavy"></div>',
    `<div class="sec-head">
  <h2>${esc(section.name)}</h2>
  <div class="r">${esc(section.pageNo)} 版 · ${section.items.length} 条<br>${esc(section.desc)}</div>
</div>`,
    entries || '<p class="ledebrief">本窗口内该栏目没有取到条目。</p>',
    '<a class="backlink" href="index.html">← 回到头版导览</a>',
    footerBlock(report),
  ].join('\n')
  return pageShell(`${section.name} · ${editionOf(report).name} 第 ${report.issueNo} 期`, body, editionOf(report))
}
