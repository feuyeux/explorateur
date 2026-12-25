// preview.mjs —— 版面截图预览（薄封装：截图与测高复用 @feuille/core preview）
//
//   node --import tsx skills/objective-news/scripts/preview.mjs --dir examples/objective-news/2026-12-21 [--out <dir>]
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { argv as coreArgv, html as coreHtml, preview } from '../../../packages/core/src/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..', '..', '..')

export const FLAGS = {
  dir: '--dir',
  out: '--out',
  width: '--width',
  height: '--height',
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
  const rawDir = coreArgv.argValue(process.argv, FLAGS.dir)
  const dir = rawDir ? resolve(ROOT, rawDir) : ''
  if (!rawDir || !existsSync(join(dir, 'items.json'))) {
    console.error('[objective-news] 用法：preview.mjs --dir <产物目录> [--out <目录>] [--width 1200] [--height 2200]')
    process.exit(2)
  }
  const width = Number(coreArgv.argValue(process.argv, FLAGS.width) ?? '1200')
  const height = Number(coreArgv.argValue(process.argv, FLAGS.height) ?? '2200')
  const outRaw = coreArgv.argValue(process.argv, FLAGS.out)
  const outDir = outRaw ? resolve(ROOT, outRaw) : join(dir, '_preview')

  const code = preview.previewHtmlPages({
    dir,
    outDir,
    pages: pagesOf(dir),
    width,
    fallbackHeight: height,
    measureHeight: true,
    label: 'objective-news',
  })
  if (code !== 0) process.exit(code)
}

if (coreHtml.isMainModule(import.meta.url)) main()
