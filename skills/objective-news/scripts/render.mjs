// render.mjs —— 12 语新闻页面（纯字符串模板拼 HTML，零依赖）
//
// 版面语言：目标语 + 中文对照。语种属性（字体栈 / 书写方向 / 国旗 / 中文语种名）
// 一律现取 languages/ 注册表（core.data 的唯一事实源），本文件不抄第二份。
// RTL 语种（ar/he）整版 dir="rtl"；字一律走字体栈渲染（不拿成像库画字）。
import { data } from '../../../packages/core/src/index.ts'
import { STANCE_LABEL } from './sources.mjs'

export function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

/** 版面工具函数：按字符截断（中文 60 / 其他 160 上限由调用方与门禁共同约束）。 */
export function clip(text, n) {
  const s = String(text ?? '')
  return s.length > n ? s.slice(0, n) + '…' : s
}

export function fmtDate(now, opts = {}) {
  const d = new Date(now)
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', ...opts }).format(d)
}

export function fmtTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
}

export function dateLabel(now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now))
  const get = (t) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

function manifestOf(locale) {
  const m = data.languageManifests()[locale]
  if (!m) throw new Error(`无此语种目录：languages/${locale}/manifest.json`)
  return m
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#f4f1ea;color:#1c1b19;line-height:1.55}
.wrap{max-width:980px;margin:0 auto;padding:20px 18px 48px}
.masthead{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;border-bottom:3px double #1c1b19;padding-bottom:10px;margin-bottom:16px}
.flag{font-size:28px}
.masthead h1{margin:0;font-size:30px;letter-spacing:.5px}
.masthead .native{font-size:18px;opacity:.75}
.masthead .date{margin-inline-start:auto;font-size:13px;opacity:.7}
.audio-box{background:#fff;border:1px solid #d9d2c3;border-radius:8px;padding:10px 12px;margin-bottom:16px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.audio-box audio{flex:1;min-width:220px}
.audio-cap{font-size:12px;opacity:.7}
.audio-fail{font-size:12px;color:#9a2b17}
.country{margin:22px 0 8px;font-size:17px;font-weight:700;border-inline-start:4px solid #b23a2b;padding-inline-start:8px}
.country small{font-weight:400;opacity:.6;font-size:12px;margin-inline-start:6px}
.item{background:#fff;border:1px solid #e2dccf;border-radius:8px;padding:12px 14px;margin:10px 0}
.item .t{margin:0 0 6px;font-size:19px;line-height:1.35}
.item .sum{margin:4px 0;font-size:14px;color:#33302a}
.item .zh{margin:6px 0 0;font-size:13px;color:#5a554b;border-inline-start:2px solid #c9c1ae;padding-inline-start:8px}
.meta{margin-top:8px;font-size:12px;color:#6b6558;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.badge{display:inline-block;border:1px solid #c9c1ae;border-radius:999px;padding:0 7px;font-size:11px}
.meta a{color:#1f4e8c;text-decoration:none}
.also{margin-top:6px;font-size:12px;color:#6b6558}
.also a{color:#1f4e8c;text-decoration:none}
.empty{background:#fff;border:1px dashed #c9c1ae;border-radius:8px;padding:12px;color:#6b6558;font-size:13px}
.sources{margin-top:28px;border-top:1px solid #d9d2c3;padding-top:12px;font-size:12px;color:#6b6558}
.sources table{border-collapse:collapse;width:100%}
.sources td,.sources th{border-bottom:1px solid #eee7d8;padding:4px 6px;text-align:start}
.sources .fail{color:#9a2b17;font-weight:600}
.foot{margin-top:22px;font-size:12px;color:#6b6558}
.nav a{color:#1f4e8c}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin-top:18px}
.card{display:block;background:#fff;border:1px solid #e2dccf;border-radius:8px;padding:14px;text-decoration:none;color:inherit}
.card:hover{border-color:#1c1b19}
.card .cf{font-size:24px}
.card .cl{font-size:18px;font-weight:700;margin-top:4px}
.card .cn{font-size:13px;opacity:.7}
.card .cs{font-size:12px;opacity:.65;margin-top:8px}
.headline{font-size:13px;opacity:.75;margin:6px 0 0}
`

function pageShell({ lang, dir, title, body }) {
  return `<!DOCTYPE html>
<html lang="${esc(lang)}" dir="${dir === 'rtl' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body><div class="wrap">
${body}
</div></body>
</html>
`
}

function itemHtml(it) {
  const stance = STANCE_LABEL[it.stance] ?? it.stance
  const native = it.summaryNative && it.summaryNative !== 'null' ? clip(it.summaryNative, 200) : ''
  const zh = it.summaryZh && it.summaryZh !== 'null' ? clip(it.summaryZh, 80) : ''
  const also = (it.also ?? []).length
    ? `<div class="also">另有 ${it.also.length} 家报道：${it.also.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.sourceName)}</a>`).join('、')}</div>`
    : ''
  const via = it.via === 'google-news' ? `<span class="badge">聚合跳转</span>` : ''
  return `<article class="item" data-url="${esc(it.url)}" data-lang="${esc(it.langId ?? '')}">
<h3 class="t">${esc(it.title)}</h3>
${native ? `<p class="sum">${esc(native)}</p>` : ''}
${zh ? `<p class="zh">中文对照：${esc(zh)}</p>` : ''}
<div class="meta"><span class="badge">${esc(stance)}</span>${via}<span>来源：${esc(it.sourceName)}</span><span>·</span><time>${esc(fmtTime(it.publishedAt))}</time><span>·</span><a href="${esc(it.url)}" target="_blank" rel="noopener">原文链接</a></div>
${also}
</article>`
}

/** 该语种版面（news-<locale>.html）。 */
export function renderEdition(ledger, ed) {
  const m = manifestOf(ed.locale)
  const dir = m.dir === 'rtl' ? 'rtl' : 'ltr'
  const audioBox = ed.audio?.ok
    ? `<div class="audio-box"><audio controls preload="none" src="${esc(ed.audio.file)}"></audio><span class="audio-cap">${esc(ed.nativeName)} 头条旁白（自动语音，非真人）</span></div>`
    : `<div class="audio-box"><span class="audio-fail">本期无音频（${esc(ed.audio?.error ?? '未生成')}）</span></div>`
  const countries = ed.countries.map((co) => {
    const items = co.items ?? []
    const body = items.length
      ? items.map(itemHtml).join('\n')
      : `<div class="empty">本期无收录（最近 ${ledger.windowHours} 小时内，${esc(co.name)}信源无可用条目或抓取失败，见下方信源台账）</div>`
    const srcN = co.sourceCount ?? ''
    return `<section class="country-block">
<h2 class="country">${esc(co.name)}<small>${esc(co.cc)}${srcN ? ` · 信源 ${srcN} 家` : ''}</small></h2>
${body}
</section>`
  }).join('\n')
  const srcRows = (ed.sources ?? []).map((s) => {
    const stance = STANCE_LABEL[s.stance] ?? s.stance ?? ''
    const cnt = s.ok ? `${s.count} 条` : `<span class="fail">失败（${esc(s.error ?? '未知原因')}）</span>`
    return `<tr><td>${esc(s.name)}</td><td>${esc(s.cc ?? '')}</td><td>${esc(stance)}</td><td>${cnt}</td></tr>`
  }).join('\n')
  const body = `
<header class="masthead">
<span class="flag">${esc(m.flag ?? '')}</span>
<h1>${esc(m.label ?? ed.label ?? ed.locale)}</h1>
<span class="native">${esc(ed.nativeName)}</span>
<span class="date">${esc(ledger.date)} · 最近 ${ledger.windowHours} 小时 · <a class="nav" href="index.html">全部语种</a></span>
</header>
${audioBox}
${countries}
<section class="sources">
<details>
<summary>信源台账（可达 ${ed.sources.filter((s) => s.ok).length}/${ed.sources.length} 家）</summary>
<table>
<thead><tr><th>信源</th><th>国家</th><th>立场</th><th>本期收录</th></tr></thead>
<tbody>
${srcRows}
</tbody></table>
</details>
</section>
<footer class="foot">
<p>摘要为目标语中性陈述 + 中文对照；标题为原文标题未改动。来源立场标签：公共＝公营广播，国营＝国家所有/国家通讯社，流亡媒体＝注册地不在覆盖国，聚合源＝Google News 本地化 RSS（条目链接为 Google 跳转地址）。</p>
<p>本期收录 ${ed.counts.items} 条 · 信源可达 ${ed.counts.sourcesOk}/${ed.counts.sourcesTotal} 家 · 生成于 ${esc(fmtDate(ledger.nowMs, { dateStyle: 'medium', timeStyle: 'short' }))}（UTC+8）</p>
</footer>`
  return pageShell({ lang: ed.langId, dir, title: `${m.label ?? ed.locale} · 客观新闻 ${ledger.date}`, body })
}

/** 总览（index.html）：12 语导航。 */
export function renderIndex(ledger) {
  const cards = ledger.editions.map((ed) => {
    const m = manifestOf(ed.locale)
    const lead = ed.countries.flatMap((c) => c.items ?? [])[0]
    return `<a class="card" href="${esc(ed.pageFile)}">
<span class="cf">${esc(m.flag ?? '')}</span>
<div class="cl">${esc(m.label ?? ed.locale)}</div>
<div class="cn">${esc(ed.nativeName)} · ${esc(ed.locale)}</div>
<div class="cs">${ed.counts.items} 条 · 信源可达 ${ed.counts.sourcesOk}/${ed.counts.sourcesTotal}${ed.audio?.ok ? ' · 含音频' : ''}</div>
${lead ? `<div class="headline">${esc(clip(lead.title, 42))}</div>` : ''}
</a>`
  }).join('\n')
  const body = `
<header class="masthead">
<h1>12 语客观新闻</h1>
<span class="date">${esc(ledger.date)} · 最近 ${ledger.windowHours} 小时 · 每语种覆盖使用该语种的前 5 国（不足 5 国如实少列）</span>
</header>
<p class="headline">每个语种用它自己的文字，客观展示相应国家的国内时事：目标语标题 + 目标语中性摘要 + 中文对照 + 原文链接 + 内嵌该语种头条旁白。共 ${ledger.counts.items} 条 · 信源可达 ${ledger.counts.sourcesOk}/${ledger.counts.sourcesTotal} 家${ledger.counts.audioFailed ? ` · 音频失败 ${ledger.counts.audioFailed} 语种` : ''}。</p>
<div class="cards">
${cards}
</div>
<footer class="foot">
<p>语种顺序：one-page-poster §Conventions 规范序去掉中文、末尾追加意大利语。信源矩阵与淘汰清单见 skills/objective-news/references/sources-matrix.md。</p>
<p>生成于 ${esc(fmtDate(ledger.nowMs, { dateStyle: 'medium', timeStyle: 'short' }))}（UTC+8）</p>
</footer>`
  return pageShell({ lang: 'zh-CN', dir: 'ltr', title: `12 语客观新闻 · ${ledger.date}`, body })
}
