// build_episode.mjs — 「一集 = 6 条表达 × 12 语种」的产物源文件生成器
//
// 输入：examples/<proj>/data/expr.json（由 build_list.mjs 从人审底稿派生）
//      + --episode N + --out <dir>
// 输出（到 --out）：poster_src.html / cover_src.html / video_src.html /
//      voices.json / fonts.json / episode.json
//
// 与 series/fruit-vocab-series/build_episode.mjs 的差异（同一族产线，逐条写明）：
// - 一格（一个语种）装 **6 条短语**，不是 1 个词；每格统一字号（组拟合：
//   6 行都装得下的最大字号），视频里每行各自拟合（教学片里一行就是一句，
//   不靠字号对齐读）。
// - 画面上**不做逐字素着色**：短语句子长、阿拉伯/希伯来/天城的叠加层在长句上
//   收益递减而错位风险线性上升。改为「金序号 + 法语原句红 + 各语种说法墨」。
// - 封面自包含（不走 make-covers）：它要的是六句法语原文 + 十二语种名，
//   不是把 12 格海报塞进 1080p。
// - 配音：每语种一段音频，六句按顺序念，句间用本语言的分隔标点留气口；
//   标点**不进入 token**（token 是显示串的连续区间），结尾标点一律剥掉。
//
// 跑法：node series/phrase-series/build_episode.mjs --project examples/frexpr --episode 1 --out examples/frexpr/ep01
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { audit_charset } from '../../packages/poster/src/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const USINE = resolve(here, '..', '..')

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}
const PROJECT = resolve(arg('project', 'examples/frexpr'))
const EPISODE = Number(arg('episode'))
const OUT = resolve(arg('out', join(PROJECT, 'ep' + String(EPISODE).padStart(2, '0'))))
if (!EPISODE) { console.error('usage: build_episode.mjs --project <dir> --episode <N> [--out <dir>]'); process.exit(2) }

const DATA = JSON.parse(readFileSync(join(PROJECT, 'data', 'expr.json'), 'utf8'))
const LANGS = DATA.languages
const ep = DATA.episodes.find((e) => e.episode === EPISODE)
if (!ep) { console.error(`✖ expr.json 里没有第 ${EPISODE} 集`); process.exit(2) }
if (ep.items.length !== 6) { console.error(`✖ 第 ${EPISODE} 集条目数 ${ep.items.length} ≠ 6`); process.exit(2) }

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const ZW = /[\u200e\u200f\u202a-\u202e]/g // LRM/RLM 等方向标记不进画面（会把 token 切碎）
const NUMERALS = ['①', '②', '③', '④', '⑤', '⑥']

/** 显示串 → 带 `.tok` 的 HTML：token 按序落在自己的字符区间上，其余字符原样输出。
 *  `sep` 决定 token 之间补什么（显示层用空格；中文/日文不用补）。 */
function tokHtml(disp, tokens) {
  const clean = disp.replace(ZW, '')
  const parts = []
  let cursor = 0
  for (const t of tokens) {
    const at = clean.indexOf(t, cursor)
    if (at < 0) throw new Error(`token「${t}」在显示串里找不到：${clean}`)
    if (at > cursor) parts.push(esc(clean.slice(cursor, at)))
    parts.push(`<span class="tok">${esc(t)}</span>`)
    cursor = at + t.length
  }
  if (cursor < clean.length) parts.push(esc(clean.slice(cursor)))
  return parts.join('')
}
/** 纯显示串（不带 karaoke span），用于海报与封面。 */
const plain = (disp) => esc(disp.replace(ZW, ''))

const FRENCH = ep.items.map((it) => it.fr)
const FAM = { sc: 'f-sc', jp: 'f-jp', kr: 'f-kr', ar: 'f-ar', he: 'f-he', deva: 'f-deva' }
const sceneFam = (script) => FAM[script] ?? 'f-west'
// ⚠️ 家族类必须写在 class 属性**最前面**：audit_charset 的家族归属取「第一个命中
// class2fam 的类」（`break`），`class="phrase f-ar"` 会被 .phrase 抢走 → 阿文整个
// 被算进西文子集，豆腐门静默失效（本系列首次 build 实测）。

// ---------------------------------------------------------------- 海报（1240×1754，3×4 格 × 6 行）
const posterBase = readFileSync(join(USINE, 'series', 'foodnames', 'templates', 'poster_style.css'), 'utf8')
  .replace('{{KO_CSS}}', '')
const posterCss = `
/* ---------- expression series overrides ---------- */
.title-zh { font-size: 74px; letter-spacing: .05em; }
.title-sub { font-size: 16px; letter-spacing: .13em; }
.subzh { margin-top: 10px; font-size: 20px; color: var(--sub); letter-spacing: .06em; }
.grid { margin-top: 22px; }
.cell { padding: 13px 16px 10px; }
.rows { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: space-evenly; gap: 2px; }
.row { display: flex; align-items: center; gap: 9px; min-height: 0; }
.row .num { flex: none; width: 22px; text-align: center; color: var(--gold); font-weight: 700; font-size: 15px; align-self: flex-start; margin-top: 2px; }
.row .rtext { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.row .frline { font-size: 12.5px; line-height: 1.2; color: var(--vowel); letter-spacing: .01em; opacity: .92; white-space: nowrap; }
.row .phrase { white-space: nowrap; line-height: 1.26; flex: none; width: max-content; }
.legend-fr { flex: none; margin-top: 18px; border-top: 1.5px solid var(--line); padding-top: 12px;
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 26px; }
.legend-fr .li { display: flex; align-items: baseline; gap: 8px; font-size: 15.5px; color: var(--sub); }
.legend-fr .li b { color: var(--gold); font-weight: 700; }
.legend-fr .li span { color: var(--vowel); font-weight: 600; letter-spacing: .01em; }
ruby rt { font-weight: 500; }
`
const posterFit = readFileSync(join(here, 'templates', 'poster_fit.js'), 'utf8')

const posterCells = LANGS.map((L) => {
  const fam = { sc: 'f-sc', jp: 'f-jp', kr: 'f-kr', ar: 'f-ar', he: 'f-he', deva: 'f-deva' }[L.script] ?? 'f-west'
  const rows = ep.items.map((it, i) => {
    const c = it.cells[L.locale]
    return `        <div class="row"><span class="f-sc num">${NUMERALS[i]}</span><div class="rtext"><div class="f-west frline">${esc(it.fr)}</div><div class="${fam} phrase" data-fit dir="auto">${plain(c.disp)}</div></div></div>`
  }).join('\n')
  return `    <!-- ${L.locale} -->
    <div class="cell">
      <div class="cellhead"><div class="lang"><span class="f-sc">${esc(L.label)}</span><small class="f-west">${esc(L.label_en)}</small></div><div class="${fam} natv">${esc(L.natv)}</div></div>
      <div class="rows">
${rows}
      </div>
    </div>`
}).join('\n\n')

const posterHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<title>${esc(ep.title_zh)} · Twelve Languages</title>
<style>
/*__FONTS__*/
${posterBase}
${posterCss}</style>
</head>
<body>
<div class="poster">
  <header>
    <div>
      <div class="title-zh f-sc">${esc(ep.title_zh)}</div>
      <div class="title-sub"><b>${esc(DATA.series.title_en)}</b> · ${esc(ep.title_en)} <span class="f-sc">第 ${String(EPISODE).padStart(2, '0')} 集</span></div>
      <div class="subzh f-sc">${esc(ep.subtitle_zh)}</div>
    </div>
  </header>
  <div class="rule"></div>
  <div class="grid">
${posterCells}
  </div>
</div>

${posterFit}
</body>
</html>
`

// ---------------------------------------------------------------- 封面（自包含三变体：lc / pt / t34）
const coverBoot = `
<script>
const FMT = new URLSearchParams(location.search).get("fmt");
document.querySelector(".poster").classList.add(FMT === "P" ? "pt" : FMT === "T" ? "t34" : "lc");
</script>
`
const coverCss = `
/* ---------- expression cover (self-contained) ---------- */
.poster { margin: 0 auto; }
.coverbody { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; }
.coverfr { display: grid; grid-template-columns: repeat(3, 1fr); gap: 26px 40px; }
.coverfr .li { display: flex; align-items: baseline; gap: 12px; }
.coverfr .li b { color: var(--gold); font-weight: 700; }
.coverfr .li span { color: var(--vowel); font-weight: 600; white-space: nowrap; }
.chips { margin-top: 42px; display: flex; flex-wrap: wrap; gap: 12px 14px; }
.chip { border: 1.5px solid var(--line); border-radius: 999px; padding: 5px 16px; font-size: 20px; color: var(--sub); }
.coverfoot { margin-top: auto; border-top: 1.5px solid var(--line); padding-top: 14px;
  display: flex; justify-content: space-between; font-size: 18px; color: var(--mut); letter-spacing: .12em; }
.poster.lc { width: 1920px; height: 1080px; padding: 52px 72px 42px; }
.poster.lc .coverbody { justify-content: space-evenly; }
.poster.lc .title-zh { font-size: 84px; }
.poster.lc .title-sub { font-size: 22px; margin-top: 12px; }
.poster.lc .subzh { font-size: 26px; }
.poster.lc .coverfr .li span { font-size: 50px; }
.poster.lc .coverfr .li b { font-size: 30px; }
.poster.lc .chip { font-size: 27px; padding: 7px 20px; }
.poster.pt { width: 1080px; height: 1920px; padding: 64px 54px 50px; }
.poster.pt .title-zh { font-size: 76px; }
.poster.pt .title-sub { font-size: 17px; }
.poster.pt .subzh { font-size: 24px; }
.poster.pt .coverfr { grid-template-columns: 1fr; gap: 34px; }
.poster.pt .coverfr .li span { font-size: 62px; }
.poster.pt .coverfr .li b { font-size: 28px; }
.poster.pt .chips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; justify-items: center; }
.poster.pt .chip { font-size: 26px; padding: 7px 18px; }
.poster.t34 { width: 1080px; height: 1440px; padding: 46px 48px 38px; }
.poster.t34 .title-zh { font-size: 56px; }
.poster.t34 .title-sub { font-size: 14px; margin-top: 8px; }
.poster.t34 .subzh { font-size: 19px; }
.poster.t34 .coverfr { grid-template-columns: 1fr; gap: 22px; }
.poster.t34 .coverfr .li span { font-size: 52px; }
.poster.t34 .coverfr .li b { font-size: 21px; }
.poster.t34 .chips { margin-top: 30px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px 12px; justify-items: center; }
.poster.t34 .coverbody { justify-content: center; gap: 8px; }
.poster.t34 .chip { font-size: 19px; padding: 5px 14px; }
.poster.t34 .coverfoot { font-size: 15px; }
body:has(.poster.pt) .poster { border: 8px solid #FFFFFF; }
body:has(.poster.lc) .poster { border: 8px solid #FB7299; }
body:has(.poster.t34) .poster { border: 8px solid #FFFFFF; }
`
const coverHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<title>${esc(ep.title_zh)} · Cover</title>
<style>
/*__FONTS__*/
${posterBase}
${coverCss}
</style>
</head>
<body>
<div class="poster cover">
  <header>
    <div>
      <div class="title-zh f-sc">${esc(ep.title_zh)}</div>
      <div class="title-sub"><b>${esc(DATA.series.title_zh)}</b> · ${esc(ep.title_en)} <span class="f-sc">第 ${String(EPISODE).padStart(2, '0')} 集</span></div>
      <div class="subzh f-sc">${esc(ep.subtitle_zh)}</div>
    </div>
  </header>
  <div class="rule"></div>
  <div class="coverbody">
    <div class="coverfr">
${ep.items.map((it, i) => `      <div class="li"><b class="f-sc">${NUMERALS[i]}</b><span class="f-west">${esc(it.fr)}</span></div>`).join('\n')}
    </div>
    <div class="chips">
${LANGS.map((L) => `      <span class="${sceneFam(L.script)} chip">${esc(L.natv)}</span>`).join('\n')}
    </div>
  </div>
  <div class="coverfoot"><span class="f-sc">十二种语言 · 六句对照</span><span class="f-west">TWELVE LANGUAGES</span></div>
</div>

${coverBoot}
</body>
</html>
`

// ---------------------------------------------------------------- 视频（12 幕 × 6 行）
const videoBase = readFileSync(join(USINE, 'series', 'foodnames', 'templates', 'video_style.css'), 'utf8')
  .replace('{{KO_CSS}}', '')
const videoCss = `
/* ---------- expression series overrides ----------
   一行 = 一句：法语原句（红、小）+ 本语种说法（墨、大）。当前行整行提亮 + 竖条，
   未唱行 dim 0.45（版式门下限），已唱行 1.0。 */
.scene { padding: 40px 76px 32px; }
.langline { margin-top: 26px; }
.rows { flex: 1; min-height: 0; display: flex; flex-direction: column; margin-top: 10px; }
/* 行必须**等高**（flex:1 1 0）：否则行高＝内容高，fit 脚本算出的可用高只有个位数，
   本语种说法会被压到最小字号（ep01 首帧实测：整幕只剩法语原句可读）。 */
.row { flex: 1 1 0; min-height: 0; display: flex; align-items: center; gap: 26px; padding: 4px 14px 4px 18px; border-radius: 18px; position: relative; overflow: hidden; }
.row .num { flex: none; width: 46px; text-align: center; color: var(--gold); font-weight: 700; font-size: 34px; }
.row .rtext { flex: 1; min-width: 0; display: flex; align-items: center; gap: 30px; }
/* 横版：法语原句在左成一列（定宽右对齐），本语种说法在右占满剩余宽度——
   短句也能用满行高，画面右半边不再是空白（首版是上下堆叠，横向空一大片）。 */
.row .fr { flex: none; width: 400px; text-align: right; }
.row .fr { font-size: 26px; color: var(--vowel); letter-spacing: .02em; font-weight: 600; opacity: .92; }
.row .loc { white-space: nowrap; line-height: 1.18; color: var(--ink); flex: none; width: max-content; }
.row .loc .tok { transition: none; }
.row.cur { background: rgba(201, 64, 58, 0.07); }
.row.cur::before { content: ""; position: absolute; left: 4px; top: 14%; bottom: 14%; width: 6px; border-radius: 3px; background: var(--vowel); }
.row.dim .loc { opacity: .45; }
.row.dim .fr { opacity: .38; }
.row.cur .loc { opacity: 1; }
.row.sung .loc { opacity: 1; }
.tok.dim { opacity: .45; }
.tok.sung { opacity: 1; }
.tok.cur { opacity: 1; background: rgba(201, 64, 58, 0.16); }
.footrule { border-top: 2px solid var(--ink); margin-top: 10px; }
.footer { display: flex; justify-content: space-between; margin-top: 12px; font-size: 18px; color: var(--mut); letter-spacing: .10em; }
.footer .v { color: var(--vowel); }
.footer .g { color: var(--gold); }
/* 竖版：法语原句压到一行、位置在上，说法放大在下；行距收紧 */
body.vert .scene { padding: 44px 54px 40px; }
body.vert .rows { gap: 6px; }
body.vert .row { gap: 16px; padding: 6px 10px; }
body.vert .rtext { flex-direction: column; align-items: flex-start; gap: 2px; justify-content: center; }
body.vert .row .fr { width: auto; text-align: left; }
body.vert .row .num { width: 38px; font-size: 30px; }
body.vert .row .fr { font-size: 26px; }
body.vert .langline { margin-top: 18px; }
/* 竖版 1080 宽装不下「英文大题 + 页码」：页码挪到页脚右侧，题头缩到 15px */
body.vert .brand { font-size: 15px; letter-spacing: .10em; padding-right: 6px; }
body.vert .pageno { top: auto; bottom: 40px; right: 54px; font-size: 15px; }
body.vert .headrule { margin-top: 12px; }
/* 竖版页脚：页码在右下，与「配音 · EDGE TTS NEURAL」撞车——竖版隐藏右标签 */
body.vert .footer span:last-child { display: none; }
`

const dirAttr = (script) => (script === 'ar' || script === 'he' ? ' dir="rtl"' : ' dir="auto"')

const scenes = LANGS.map((L, i) => {
  const rows = ep.items.map((it, j) => {
    const c = it.cells[L.locale]
    return `    <div class="row" data-row="${j}">
      <div class="num">${NUMERALS[j]}</div>
      <div class="rtext">
        <div class="fr f-west"${dirAttr('latin')}>${esc(it.fr)}</div>
        <div class="${sceneFam(L.script)} loc"${dirAttr(L.script)}>${tokHtml(c.disp, c.tokens)}</div>
      </div>
    </div>`
  }).join('\n')
  return `<!-- ${i + 1} ${L.locale} -->
<section class="scene" id="sc-${L.locale}" data-lang="${L.locale}">
  <div class="f-west brand"><b>${esc(DATA.series.title_en)}</b> · <span class="f-sc gold">${esc(ep.title_zh)}</span></div>
  <div class="f-west pageno">${String(i + 1).padStart(2, '0')} / 12</div>
  <div class="headrule"></div>
  <div class="langline"><span class="f-sc langlabel">${esc(L.label)}<small class="f-west">${esc(L.label_en)}</small></span><span class="${sceneFam(L.script)} natv">${esc(L.natv)}</span></div>
  <div class="rows">
${rows}
  </div>
  <div class="footrule"></div>
  <div class="footer"><span class="f-sc"><span class="v">■</span> 法语原句 · <span class="g">■</span> 序号 · 深色 = 本语种说法</span><span class="f-sc">配音 · EDGE TTS NEURAL</span></div>
</section>`
}).join('\n\n')

const videoScript = readFileSync(join(here, 'templates', 'video_script.js'), 'utf8')

const videoHtml = `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<title>${esc(ep.title_zh)} · Video Scenes</title>
<style>
/*__FONTS__*/
${videoBase}
${videoCss}</style>
</head>
<body>

${scenes}

${videoScript}
</body>
</html>
`

// ---------------------------------------------------------------- 配音脚本
// 一语言一段：六句按顺序念，句间用本语言的分隔标点留气口（实测可用：
// 中文「，」与德语「, 」都不产生 null token；结尾不带标点——结尾标点会吃掉
// 最后一个 token 的边界，见 karaoke references/av-sync.md §1b）。
const CLAUSE_SEP = { 'zh-CN': '，', 'ja-JP': '，', 'ar-SA': '، ', 'he-IL': ', ' }
const wordsPerLang = (L) => ep.items.flatMap((it) => it.cells[L.locale].tokens)
const voices = {
  tts_dir: 'tts',
  langs: LANGS.map((L) => {
    const toks = wordsPerLang(L)
    const sep = CLAUSE_SEP[L.locale] ?? ', '
    const text = ep.items.map((it) => {
      const c = it.cells[L.locale]
      // 配音串 = token 按原间距拼回（空格或空串），保证 token 是 text 的连续区间
      return /\s/.test(c.say) ? c.say : c.say
    }).join(sep)
    return {
      locale: L.locale,
      persona: L.persona,
      latin: L.latin,
      gender: null,
      voice: L.voice,
      text,
      tokens: toks,
    }
  }),
}

// ---------------------------------------------------------------- 落盘 + 字体子集收敛
mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'poster_src.html'), posterHtml, 'utf8')
writeFileSync(join(OUT, 'cover_src.html'), coverHtml, 'utf8')
writeFileSync(join(OUT, 'video_src.html'), videoHtml, 'utf8')
writeFileSync(join(OUT, 'voices.json'), JSON.stringify(voices, null, 1) + '\n', 'utf8')
writeFileSync(join(OUT, 'episode.json'), JSON.stringify({ episode: EPISODE, slug: ep.slug, title_zh: ep.title_zh, title_en: ep.title_en, items: ep.items }, null, 1) + '\n', 'utf8')

const FAMILY_CLASSES = {
  'Food SC': ['f-sc'],
  'Food JP': ['f-jp'],
  'Food KR': ['f-kr'],
  'Food Arabic': ['f-ar'],
  'Food Hebrew': ['f-he'],
  'Food Deva': ['f-deva'],
  'Food West': ['f-west'],
}
const GOOGLE = {
  'Food SC': 'Noto+Serif+SC:wght@400;600;700',
  'Food JP': 'Noto+Sans+JP:wght@500',
  'Food KR': 'Noto+Sans+KR:wght@500',
  'Food Arabic': 'Noto+Sans+Arabic:wght@500',
  'Food Hebrew': 'Noto+Sans+Hebrew:wght@500',
  'Food Deva': 'Noto+Sans+Devanagari:wght@500',
  'Food West': 'Noto+Sans:wght@400;500;600;700',
}
const fontsPath = join(OUT, 'fonts.json')
const spec = Object.keys(FAMILY_CLASSES).map((family) => ({ family, google: GOOGLE[family], text: '', classes: FAMILY_CLASSES[family] }))
writeFileSync(fontsPath, JSON.stringify(spec, null, 1) + '\n', 'utf8')

for (const src of [join(OUT, 'poster_src.html'), join(OUT, 'video_src.html'), join(OUT, 'cover_src.html')]) {
  for (let round = 0; round < 20; round++) {
    const [missing] = audit_charset.check(src, fontsPath)
    if (missing.length === 0) break
    for (const { fam, ch } of missing) {
      const e = spec.find((x) => x.family === fam)
      if (e && !e.text.includes(ch)) e.text += ch
    }
    writeFileSync(fontsPath, JSON.stringify(spec, null, 1) + '\n', 'utf8')
  }
  const [missing, counts] = audit_charset.check(src, fontsPath)
  if (missing.length > 0) {
    console.error(`✖ 字体子集未收敛：${src}`)
    for (const m of missing.slice(0, 20)) console.error(`  ${m.fam}: '${m.ch}' ${m.code}`)
    process.exit(1)
  }
  console.log(`${src.split(/[\\/]/).pop()}：子集收敛 ${JSON.stringify(counts)}`)
}

console.log(`✔ built ep${EPISODE} ${ep.slug} → ${OUT}`)
