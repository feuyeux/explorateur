// preview.mjs —— 出报预览：把头版（与各版详情）截成 PNG
//
//   node tools/ai-daily/preview.mjs [--dir examples/ai-daily/2026/12/01] [--width 1400]
//
// **为什么要截图**：交付前必须人眼过一遍——门禁只管「一致」，亲眼看负责「正确」。
// 版式塌了、字重不对、SVG 画歪了，只有看图才发现得了。
//
// **浏览器不写死路径**：走 @feuille/core 的 platform resolver（Edge → Chrome →
// Chromium 依次探测），全仓唯一事实源（AGENTS.md 跨平台硬约定 1）。
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import { platform } from '../../../packages/core/src/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
// <repo>/usine/skills/ai-daily/scripts/preview.mjs → 往上 3 级是 usine 根
const USINE = resolve(here, '..', '..', '..')

/**
 * 本脚本的旗标**字面量清单**（理由同 build_daily.mjs 的 FLAGS）：
 * 旗标名藏在拼接里，门禁扫不到，说明书写了真能传的旗标也会被判成幻觉旗标。
 */
export const FLAGS = {
  dir: '--dir',
  out: '--out',
  width: '--width',
  height: '--height',
  slice: '--slice',
  all: '--all',
}

/** 取旗标值：读 `--name value` 形式。 */
function arg(name, dflt) {
  const i = process.argv.indexOf(FLAGS[name] ?? '--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}

const DIR = resolve(USINE, arg('dir', join('examples', 'ai-daily')))
const WIDTH = Number(arg('width', '1400'))
const OUT = resolve(USINE, arg('out', join('examples', 'ai-daily', '_preview')))
const SLICE = Number(arg('slice', '0'))

/**
 * 浏览器可执行文件路径。**运行期才探测**——
 * 本模块被单测 import 时不该去找浏览器、更不该截图，
 * 所以整段执行流程都在 `main()` 里，由主模块守卫触发。
 */
let browser = null

/**
 * 判定一个文件是不是本脚本该清的预览产物（纯函数，可单测）。
 *
 * 只清 `.png` 与 `_*.html`：前者是截图，后者是量高/切片用的临时 HTML。
 * 别的一律不动——输出目录里若有人放了别的东西，不该被预览脚本顺手删掉。
 */
export function isPreviewArtifact(name) {
  if (name.endsWith('.png')) return true
  return name.startsWith('_') && name.endsWith('.html')
}

/**
 * 清掉上一轮的预览产物。
 *
 * **为什么必须清**：本目录只放本脚本自己产的 PNG 与临时 HTML。
 * 留着上一轮的切片，人眼核验时打开的可能是**旧版面**——
 * 2026-12-01 实测踩到：这一轮头版已是 195 条，但 `index.png` 还停在上
 * 一轮的 190 条（上一版页面更矮、没被覆盖），差点照着旧图核验新版面；
 * 切片数变少的页面还会留下 `p02-model.s04~s07` 这种**已不存在页面的残留切片**。
 */
function cleanOut(dir) {
  for (const f of readdirSync(dir)) {
    if (isPreviewArtifact(f)) rmSync(join(dir, f), { force: true })
  }
}

/**
 * 量页面真实高度（一次 --dump-dom，标题里带出 scrollHeight）。
 *
 * **为什么必须量**：页面高度随条目数变（150 条的头版 ≈ 2400px，条目少的
 * 详情页可能只有 700px）。写死窗口高要么截半截、要么留一大片空白——
 * 实测写 5600 时底部空了近一半。
 */
function measureHeight(htmlPath) {
  const probe = join(OUT, '_probe.html')
  const html = readFileSync(htmlPath, 'utf8').replace(
    '</body>',
    "<script>document.title='H'+document.documentElement.scrollHeight;</script></body>",
  )
  writeFileSync(probe, html, 'utf8')
  const dom = execFileSync(
    browser,
    ['--headless=new', '--disable-gpu', ...platform.HEADLESS_FLAGS, '--hide-scrollbars',
      '--force-device-scale-factor=1', '--window-size=' + WIDTH + ',1200',
      '--virtual-time-budget=3000', '--dump-dom', pathToFileURL(probe).href],
    { timeout: 180_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const m = /<title>H(\d+)<\/title>/.exec(dom)
  return m ? Number(m[1]) : null
}

/** 截一页：窗口高度按实测内容高度给足（+ 视口亏空补偿由 core 负责）。 */
function shoot(pageFile, outPng) {
  const htmlPath = join(DIR, pageFile)
  if (!existsSync(htmlPath)) {
    console.error(`[ai-daily preview] 缺页面：${htmlPath}`)
    return false
  }
  const measured = measureHeight(htmlPath)
  const height = measured ? measured + 40 : Number(arg('height', '3000'))

  if (SLICE > 0 && measured && measured > SLICE) {
    // 超长详情页（实测 p04 高 15742px）整张截图会被压成看不清的细条。
    // 按 SLICE 高度切片：body 上移 N px，窗口只给 SLICE 高，逐片截。
    const shots = Math.ceil(measured / SLICE)
    for (let i = 0; i < shots; i++) {
      const y = i * SLICE
      const tmp = join(OUT, '_slice.html')
      const html = readFileSync(htmlPath, 'utf8').replace(
        '</head>',
        `<style>body{position:relative;top:-${y}px}</style></head>`,
      )
      writeFileSync(tmp, html, 'utf8')
      const slicePng = outPng.replace(/\.png$/, `.s${String(i + 1).padStart(2, '0')}.png`)
      execFileSync(
        browser,
        [
          '--headless=new', '--disable-gpu', ...platform.HEADLESS_FLAGS, '--hide-scrollbars',
          '--force-device-scale-factor=1', `--window-size=${WIDTH},${SLICE}`,
          `--screenshot=${slicePng}`, '--virtual-time-budget=3000',
          pathToFileURL(tmp).href,
        ],
        { timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'] },
      )
      console.log(`[ai-daily preview] ${pageFile} 切片 ${i + 1}/${shots}（y=${y}）→ ${slicePng}`)
    }
    // 切片之外**照样出一张整页长图**：它是「全貌参考」——
    // 只留切片会看不出这一版的整体节奏（版面塌没塌、留白匀不匀）。
    // 出图失败（超长页在某些内核上会超限）**不许中断**：切片已经拿到了，
    // 整页只是参考件，缺了不影响人眼核验。
    try {
      execFileSync(
        browser,
        [
          '--headless=new', '--disable-gpu', ...platform.HEADLESS_FLAGS, '--hide-scrollbars',
          '--force-device-scale-factor=1', `--window-size=${WIDTH},${height}`,
          `--screenshot=${outPng}`, '--virtual-time-budget=3000',
          pathToFileURL(htmlPath).href,
        ],
        { timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'] },
      )
      console.log(`[ai-daily preview] ${pageFile} → ${outPng}（整页，内容高 ${measured}px）`)
    } catch (e) {
      console.warn(`[ai-daily preview] ${pageFile} 整页长图未生成（不影响切片核验）：${e?.message ?? e}`)
    }
    return true
  }

  execFileSync(
    browser,
    [
      '--headless=new', '--disable-gpu', ...platform.HEADLESS_FLAGS, '--hide-scrollbars',
      '--force-device-scale-factor=1', `--window-size=${WIDTH},${height}`,
      `--screenshot=${outPng}`, '--virtual-time-budget=3000',
      pathToFileURL(htmlPath).href,
    ],
    { timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  console.log(`[ai-daily preview] ${pageFile} → ${outPng}（内容高 ${measured ?? '未知'}px）`)
  return true
}

/**
 * 主流程。
 *
 * **为什么包成函数**：本模块要被单测 import（验「旧产物清理」的口径）。
 * 顶层直接执行的话，一 import 就去找浏览器、截一整轮图——
 * 单测会变成一次真实截图。所以整段执行只在**主模块**时触发。
 */
export function main() {
  if (!existsSync(DIR)) {
    console.error(`[ai-daily preview] 目录不存在：${DIR}`)
    process.exit(2)
  }
  browser = platform.browserPath()
  if (!browser) {
    console.error('[ai-daily preview] 找不到 Chromium 内核浏览器（用 @feuille/core platform resolver 探测）')
    process.exit(2)
  }
  console.log(`[ai-daily preview] 浏览器：${browser}`)

  mkdirSync(OUT, { recursive: true })
  cleanOut(OUT)

  const pages = process.argv.includes(FLAGS.all)
    ? ['index.html', ...readFileSync(join(DIR, 'items.json'), 'utf8').match(/"pageFile":\s*"([^"]+)"/g)
      .map((s) => s.replace(/.*"([^"]+)"/, '$1'))]
    : ['index.html']

  for (const p of pages) {
    const out = join(OUT, p.replace(/\.html$/, '.png'))
    const ok = shoot(p, out)
    if (ok) console.log(`[ai-daily preview] ${p} → ${out}`)
  }
  console.log(`[ai-daily preview] 输出目录：${OUT}`)
}

/** 本模块是不是被当作主模块直接跑（而不是被 import）。 */
function isMainModule() {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return pathToFileURL(resolve(entry)).href === import.meta.url
  } catch {
    return false
  }
}

if (isMainModule()) main()
