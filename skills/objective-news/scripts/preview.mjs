// preview.mjs —— 版面截图预览（人眼核验用）：把总览与各语种页截成 PNG
//
//   node --import tsx skills/objective-news/scripts/preview.mjs --dir examples/objective-news/2026-12-21 [--out <dir>]
//
// **为什么要截图**：门禁只管「一致」，亲眼看负责「正确」——RTL（阿/希）与天城文
// 的字形、版面塌没塌，只有看图才发现。浏览器路径走 @feuille/core 的 platform
// resolver（跨平台唯一事实源），不写死可执行名。
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

import { platform } from '../../../packages/core/src/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..', '..', '..')

export const FLAGS = {
  dir: '--dir',
  out: '--out',
  width: '--width',
  height: '--height',
}

function arg(name, dflt) {
  const i = process.argv.indexOf(FLAGS[name] ?? '--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}

/** 待截图的页面清单（从产物目录读，不用内存对象）。 */
export function pagesOf(dir) {
  const out = []
  if (existsSync(join(dir, 'index.html'))) out.push('index.html')
  for (const f of readdirSync(dir)) {
    if (/^news-.*\.html$/.test(f)) out.push(f)
  }
  return out.sort()
}

function main() {
  const dir = resolve(ROOT, arg('dir', ''))
  if (!arg('dir') || !existsSync(join(dir, 'items.json'))) {
    console.error('[objective-news] 用法：preview.mjs --dir <产物目录> [--out <目录>] [--width 1200] [--height 2200]')
    process.exit(2)
  }
  const width = Number(arg('width', '1200'))
  const height = Number(arg('height', '2200'))
  const outDir = resolve(ROOT, arg('out', join(dir, '_preview')))
  const browser = platform.browserPath()
  if (!browser) {
    console.error('[objective-news] 找不到浏览器（Edge / Chrome / Chromium）')
    process.exit(2)
  }
  mkdirSync(outDir, { recursive: true })
  for (const f of readdirSync(outDir)) if (f.endsWith('.png')) rmSync(join(outDir, f))
  const pages = pagesOf(dir)
  for (const page of pages) {
    const png = join(outDir, page.replace(/\.html$/, '.png'))
    execFileSync(browser, [
      '--headless=new', '--disable-gpu', ...platform.HEADLESS_FLAGS, '--hide-scrollbars',
      `--window-size=${width},${height}`,
      `--screenshot=${png}`,
      '--virtual-time-budget=3000',
      pathToFileURL(join(dir, page)).href,
    ], { stdio: 'ignore' })
    if (!existsSync(png) || !readFileSync(png).length) {
      console.error(`[objective-news] 截图失败：${page}`)
      process.exit(1)
    }
    console.log(`[objective-news] 预览 ${page} → ${png}`)
  }
}

function isMainModule() {
  const entry = process.argv[1]
  if (!entry) return false
  try { return pathToFileURL(resolve(entry)).href === import.meta.url } catch { return false }
}
const isMain = isMainModule()
if (isMain) main()
