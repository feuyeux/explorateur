// preview.mjs —— 出报预览（薄封装：测高 / 切片 / 清理复用 @feuille/core preview）
//
//   node --import tsx skills/ai-daily/scripts/preview.mjs [--dir examples/ai-daily/2026/12/01] [--width 1400]
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { argv as coreArgv, html as coreHtml, preview } from '../../../packages/core/src/index.ts'

export { isPreviewArtifact } from '../../../packages/core/src/preview.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '..', '..', '..')

export const FLAGS = {
  dir: '--dir',
  out: '--out',
  width: '--width',
  height: '--height',
  slice: '--slice',
  all: '--all',
}

function arg(name, dflt) {
  return coreArgv.argValue(process.argv, FLAGS[name] ?? '--' + name) ?? dflt
}

export function main() {
  const dir = resolve(ROOT, arg('dir', join('examples', 'ai-daily')))
  const outDir = resolve(ROOT, arg('out', join('examples', 'ai-daily', '_preview')))
  const width = Number(arg('width', '1400'))
  const fallbackHeight = Number(arg('height', '3000'))
  const slice = Number(arg('slice', '0'))

  const pages = process.argv.includes(FLAGS.all)
    ? ['index.html', ...(readFileSync(join(dir, 'items.json'), 'utf8').match(/"pageFile":\s*"([^"]+)"/g) ?? [])
        .map((s) => s.replace(/.*"([^"]+)"/, '$1'))]
    : ['index.html']

  const code = preview.previewHtmlPages({
    dir,
    outDir,
    pages,
    width,
    fallbackHeight,
    slice,
    measureHeight: true,
    label: 'ai-daily preview',
  })
  if (code !== 0) process.exit(code)
}

if (coreHtml.isMainModule(import.meta.url)) main()
