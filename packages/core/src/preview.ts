// preview.ts — HTML 版面 headless 截图预览（library 模块）。
//
// 供 ai-daily、objective-news 等静态 HTML 产出 skill 共用：
//   · isPreviewArtifact / cleanPreviewDir — 只清本工具自己的 .png 与 _*.html
//   · measurePageHeight                   — 一次 --dump-dom 量真实 scrollHeight
//   · shootPreviewPage / previewHtmlPages — 统一带 HEADLESS_FLAGS + viewportDeficit 补偿 + 可选切片
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { browserPath, HEADLESS_FLAGS, viewportDeficit } from './platform.js'

/** 判定一个文件名是不是预览工具自产的临时/截图产物（不误删用户文件）。 */
export function isPreviewArtifact(name: string): boolean {
  if (name.endsWith('.png')) return true
  return name.startsWith('_') && name.endsWith('.html')
}

/** 清理输出目录里上一轮的预览产物。 */
export function cleanPreviewDir(dir: string): void {
  if (!existsSync(dir)) return
  for (const f of readdirSync(dir)) {
    if (isPreviewArtifact(f)) rmSync(join(dir, f), { force: true })
  }
}

/** 一次 --dump-dom 量页面真实 scrollHeight。 */
export function measurePageHeight(
  browser: string,
  htmlPath: string,
  width: number,
  scratchDir: string,
  budgetMs = 3000,
): number | null {
  const probe = join(scratchDir, '_probe.html')
  const html = readFileSync(htmlPath, 'utf8').replace(
    '</body>',
    "<script>document.title='H'+document.documentElement.scrollHeight;</script></body>",
  )
  writeFileSync(probe, html, 'utf8')
  const dom = execFileSync(
    browser,
    [
      '--headless=new', '--disable-gpu', ...HEADLESS_FLAGS, '--hide-scrollbars',
      '--force-device-scale-factor=1', `--window-size=${width},1200`,
      `--virtual-time-budget=${budgetMs}`, '--dump-dom', pathToFileURL(probe).href,
    ],
    { timeout: 180_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const m = /<title>H(\d+)<\/title>/.exec(dom)
  return m ? Number(m[1]) : null
}

function capturePng(
  browser: string,
  htmlPath: string,
  outPng: string,
  width: number,
  height: number,
  budgetMs: number,
): void {
  const deficit = viewportDeficit(browser)
  const winW = width + deficit.width
  const winH = height + deficit.height
  execFileSync(
    browser,
    [
      '--headless=new', '--disable-gpu', ...HEADLESS_FLAGS, '--hide-scrollbars',
      '--force-device-scale-factor=1', `--window-size=${winW},${winH}`,
      `--screenshot=${outPng}`, `--virtual-time-budget=${budgetMs}`,
      pathToFileURL(htmlPath).href,
    ],
    { timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'] },
  )
}

export interface ShootPreviewOptions {
  htmlPath: string
  outPng: string
  scratchDir: string
  width: number
  fallbackHeight?: number
  slice?: number
  measureHeight?: boolean
  budgetMs?: number
  label?: string
}

/** 截单页 HTML → PNG（默认实测高度 + 视口亏空补偿；超长页支持切片 + 整页参考图）。 */
export function shootPreviewPage(browser: string, opts: ShootPreviewOptions): boolean {
  const {
    htmlPath,
    outPng,
    scratchDir,
    width,
    fallbackHeight = 3000,
    slice = 0,
    measureHeight: doMeasure = true,
    budgetMs = 3000,
    label = 'preview',
  } = opts
  if (!existsSync(htmlPath)) {
    console.error(`[${label}] 缺页面：${htmlPath}`)
    return false
  }
  const measured = doMeasure ? measurePageHeight(browser, htmlPath, width, scratchDir, budgetMs) : null
  const height = measured ? measured + 40 : fallbackHeight

  if (slice > 0 && measured && measured > slice) {
    const shots = Math.ceil(measured / slice)
    for (let i = 0; i < shots; i++) {
      const y = i * slice
      const tmp = join(scratchDir, '_slice.html')
      const html = readFileSync(htmlPath, 'utf8').replace(
        '</head>',
        `<style>body{position:relative;top:-${y}px}</style></head>`,
      )
      writeFileSync(tmp, html, 'utf8')
      const slicePng = outPng.replace(/\.png$/, `.s${String(i + 1).padStart(2, '0')}.png`)
      capturePng(browser, tmp, slicePng, width, slice, budgetMs)
      console.log(`[${label}] 切片 ${i + 1}/${shots}（y=${y}）→ ${slicePng}`)
    }
    try {
      capturePng(browser, htmlPath, outPng, width, height, budgetMs)
      console.log(`[${label}] 整页 → ${outPng}（内容高 ${measured}px）`)
    } catch (e) {
      console.warn(`[${label}] 整页长图未生成（不影响切片核验）：${(e as Error)?.message ?? e}`)
    }
    return true
  }

  capturePng(browser, htmlPath, outPng, width, height, budgetMs)
  if (!existsSync(outPng) || !readFileSync(outPng).length) {
    console.error(`[${label}] 截图为空：${outPng}`)
    return false
  }
  console.log(`[${label}] ${outPng}（内容高 ${measured ?? `${height}（回退）`}px）`)
  return true
}

export interface PreviewBatchOptions {
  dir: string
  outDir: string
  pages: readonly string[]
  width?: number
  fallbackHeight?: number
  slice?: number
  measureHeight?: boolean
  budgetMs?: number
  label?: string
}

/** 批量截图一个产物目录的指定页面列表；返回退出码（0 / 1 / 2）。 */
export function previewHtmlPages(opts: PreviewBatchOptions): number {
  const {
    dir,
    outDir,
    pages,
    width = 1400,
    fallbackHeight = 3000,
    slice = 0,
    measureHeight: doMeasure = true,
    budgetMs = 3000,
    label = 'preview',
  } = opts
  if (!existsSync(dir)) {
    console.error(`[${label}] 目录不存在：${dir}`)
    return 2
  }
  const browser = browserPath()
  if (!browser) {
    console.error(`[${label}] 找不到 Chromium 内核浏览器（Edge / Chrome / Chromium）`)
    return 2
  }
  console.log(`[${label}] 浏览器：${browser}`)
  mkdirSync(outDir, { recursive: true })
  cleanPreviewDir(outDir)

  for (const p of pages) {
    const outPng = join(outDir, p.replace(/\.html$/, '.png'))
    const ok = shootPreviewPage(browser, {
      htmlPath: join(dir, p),
      outPng,
      scratchDir: outDir,
      width,
      fallbackHeight,
      slice,
      measureHeight: doMeasure,
      budgetMs,
      label,
    })
    if (!ok) return 1
  }
  console.log(`[${label}] 输出目录：${outDir}`)
  return 0
}
