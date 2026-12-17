// build_list.mjs — 法语表达系列：人审底稿 md → 派生 json（唯一入口）
//
// 输入：examples/<proj>/data/expr-12lang.md（人审底稿，唯一事实源）
// 输出：examples/<proj>/data/expr.json（派生物，带 generated_from）
//
// 纪律：
// - **json 是派生物**，任何人改了词都要改 md 再重跑本脚本（`--force` 才覆盖，
//   与 foodnames/fruitnames 的 build_fruitlist 同口径）；坏数据不落盘。
// - 省略号 `…` 只活在显示层：配音文本里剥掉（TTS 不念省略号），但记下
//   pre/post 位置，渲染时按原位置还原。
// - token 切分规则一处定义（say 里有空格 → 按空格；纯 CJK（中/日）→ 逐字；
//   其余 → 整句一个 token）。词级时间戳由 @feuille/karaoke 从这些 token 算。
//
// 跑法：node series/phrase-series/build_list.mjs --project examples/frexpr [--force]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const USINE = resolve(here, '..', '..')

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}

const PROJ = resolve(arg('project', 'examples/frexpr'))
const FORCE = process.argv.includes('--force')
const MD = join(PROJ, 'data', 'expr-12lang.md')
const JSON_OUT = join(PROJ, 'data', 'expr.json')

// ---------------------------------------------------------------- 语种班底（12 语种，规范顺序）
// 顺序的唯一事实源是 skills/one-page-poster §Conventions；音色取自
// edge-tts 神经音色（有词级 WordBoundary），人设名取 personas/personas.json。
export const LANGS = [
  { locale: 'zh-CN', label: '汉语', label_en: 'CHINESE', natv: '中文', script: 'sc', voice: 'zh-CN-XiaoxiaoNeural', persona: '林小满', latin: 'Lín Xiǎomǎn', token_mode: 'char' },
  { locale: 'en-US', label: '英语', label_en: 'ENGLISH', natv: 'English', script: 'latin', voice: 'en-US-JennyNeural', persona: 'Ruby', latin: 'Ruby', token_mode: 'word' },
  { locale: 'de-DE', label: '德语', label_en: 'GERMAN', natv: 'Deutsch', script: 'latin', voice: 'de-DE-ConradNeural', persona: 'Felix', latin: 'Felix', token_mode: 'word' },
  { locale: 'fr-FR', label: '法语', label_en: 'FRENCH', natv: 'Français', script: 'latin', voice: 'fr-FR-HenriNeural', persona: 'Théo', latin: 'Théo', token_mode: 'word' },
  { locale: 'es-ES', label: '西班牙语', label_en: 'SPANISH', natv: 'Español', script: 'latin', voice: 'es-ES-ElviraNeural', persona: 'Lucía', latin: 'Lucía', token_mode: 'word' },
  { locale: 'ru-RU', label: '俄语', label_en: 'RUSSIAN', natv: 'Русский', script: 'cyrillic', voice: 'ru-RU-SvetlanaNeural', persona: 'Аня', latin: 'Anya', token_mode: 'word' },
  { locale: 'el-GR', label: '希腊语', label_en: 'GREEK', natv: 'Ελληνικά', script: 'greek', voice: 'el-GR-NestorasNeural', persona: 'Νίκος', latin: 'Nikos', token_mode: 'word' },
  { locale: 'hi-IN', label: '印地语', label_en: 'HINDI', natv: 'हिन्दी', script: 'deva', voice: 'hi-IN-MadhurNeural', persona: 'अर्जुन', latin: 'Arjun', token_mode: 'word' },
  { locale: 'ar-SA', label: '阿拉伯语', label_en: 'ARABIC', natv: 'العربية', script: 'ar', voice: 'ar-SA-HamedNeural', persona: 'عمر', latin: 'Omar', token_mode: 'word' },
  { locale: 'he-IL', label: '希伯来语', label_en: 'HEBREW', natv: 'עברית', script: 'he', voice: 'he-IL-HilaNeural', persona: 'נועה', latin: 'Noa', token_mode: 'word' },
  { locale: 'ja-JP', label: '日语', label_en: 'JAPANESE', natv: '日本語', script: 'jp', voice: 'ja-JP-KeitaNeural', persona: 'リク', latin: 'Riku', token_mode: 'char' },
  { locale: 'ko-KR', label: '韩语', label_en: 'KOREAN', natv: '한국어', script: 'kr', voice: 'ko-KR-SunHiNeural', persona: '서연', latin: 'Seoyeon', token_mode: 'word' },
]

// 标点不许进 TTS 文本：edge-tts 的 WordBoundary 会把逗号并进词边界，token 时间对不上
// （karaoke references/av-sync.md §1a）。显示层保留逗号，配音层剥掉。
const PUNCT = /[,.،؛;:!?。、！？]/g

/** 表格一行的 12 个语种格 → 每格 {disp, say, tokens}。
 *  `disp` = 显示串（含省略号与逗号，原样）；`say` = 配音串（剥标点与省略号）；
 *  `tokens` = 逐个 token 串，必须能在 disp 里**按序**找到（渲染时靠它切 span）。 */
export function parseCell(raw, tokenMode) {
  const disp = String(raw).trim()
  if (!disp) return null
  const say = disp.replace(PUNCT, '').replace(/…/g, ' ').replace(/\s+/g, ' ').trim()
  if (!say) return { error: `配音文本为空：${disp}` }
  let tokens
  if (/\s/.test(say)) tokens = say.split(' ')
  else if (tokenMode === 'char') tokens = [...say]
  else tokens = [say]
  // 显示层切 span 的前提：token 必须按序出现在 disp 里
  let cursor = 0
  for (const t of tokens) {
    const at = disp.indexOf(t, cursor)
    if (at < 0) return { error: `token「${t}」在显示串里找不到（${disp}）` }
    cursor = at + t.length
  }
  return { disp, say, tokens }
}

const md = readFileSync(MD, 'utf8')
const lines = md.split(/\r?\n/)

// 章节：`## 集 01 · …`；表头分隔行之后才是数据行
const episodes = []
let cur = null
for (const ln of lines) {
  const h = ln.match(/^##\s*集\s*(\d+)\s*·\s*(.+)$/)
  if (h) {
    cur = { episode: Number(h[1]), slug: '', title_zh: '', title_en: '', items: [] }
    episodes.push(cur)
    continue
  }
  const h2 = ln.match(/^##\s*(.+)$/)
  if (h2) { cur = null; continue }
  if (!cur || !ln.startsWith('|')) continue
  if (/^\|\s*-+/.test(ln.replace(/\s/g, '')) || /^\|\s*键\s*\|/.test(ln)) continue
  const cols = ln.split('|').slice(1, -1).map((s) => s.trim())
  if (cols.length !== 3 + LANGS.length) {
    console.error(`✖ 列数 ${cols.length} ≠ ${3 + LANGS.length}：${ln.slice(0, 60)}…`)
    process.exit(1)
  }
  const [key, fr, gloss, ...cells] = cols
  const item = { key, fr, gloss_zh: gloss, cells: {} }
  let bad = false
  LANGS.forEach((L, i) => {
    const c = parseCell(cells[i], L.token_mode)
    if (!c) { console.error(`✖ 空格：ep${cur.episode} ${key} ${L.locale}`); bad = true; return }
    if (c.error) { console.error(`✖ ${c.error}（ep${cur.episode} ${key} ${L.locale}）`); bad = true; return }
    item.cells[L.locale] = c
  })
  if (bad) process.exit(1)
  cur.items.push(item)
}

if (episodes.length === 0) { console.error('✖ 没解析到任何一集'); process.exit(1) }
for (const ep of episodes) {
  if (ep.items.length !== 6) { console.error(`✖ 第 ${ep.episode} 集条目数 ${ep.items.length} ≠ 6`); process.exit(1) }
  // 同一集内每行 12 格必须互不相同（同语种内撞词 = 两格教同一句话）
  const seen = new Map()
  for (const it of ep.items) for (const L of LANGS) {
    const s = it.cells[L.locale].say
    const k = L.locale + ':' + s
    if (seen.has(k)) { console.error(`✖ ep${ep.episode} ${L.locale} 有两格同文：${s}`); process.exit(1) }
    seen.set(k, it.key)
  }
}

// 集标题（人写，md 的 `## 集 0N · XXX` 只给中文；英文副题与 slug 在表里补一条注释不行，
// 所以标题事实源放这里——只放标题，不放内容）
const TITLES = {
  1: { slug: 'je-que', title_zh: '「我认为」六句式', title_en: 'SIX "JE … QUE" PATTERNS', subtitle_zh: '六种「我觉得」，语气从轻到重' },
  2: { slug: 'nimporte', title_zh: '「随便哪个」六连词', title_en: 'SIX "N\'IMPORTE" WORDS', subtitle_zh: '不挑人、不挑事、不挑时地' },
}
for (const ep of episodes) {
  const t = TITLES[ep.episode]
  if (!t) { console.error(`✖ 第 ${ep.episode} 集没有标题登记`); process.exit(1) }
  Object.assign(ep, t)
}

const out = {
  generated_from: 'data/expr-12lang.md',
  note: '派生物：改词请改 md 后重跑 build_list.mjs --force',
  series: { id: 'frexpr', title_zh: '法语表达 · 十二语种', title_en: 'FRENCH PATTERNS IN TWELVE LANGUAGES' },
  languages: LANGS,
  episodes,
}

if (existsSync(JSON_OUT) && !FORCE) {
  console.error(`✖ ${JSON_OUT} 已存在（生成类命令默认不覆盖，确定要重生就加 --force）`)
  process.exit(1)
}
writeFileSync(JSON_OUT, JSON.stringify(out, null, 1) + '\n', 'utf8')
console.log(`✔ ${JSON_OUT}：${episodes.length} 集 × ${episodes.reduce((n, e) => n + e.items.length, 0)} 条 × ${LANGS.length} 语种`)
