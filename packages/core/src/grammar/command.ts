import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { FeuilleError } from '../errors.js'
import { parseAtlas } from './schema.js'
import { renderAtlas } from './render.js'

const help = '用法：feuille grammar check <输入.json> | render <输入.json> <输出.html> [--force]'

export function run(action: 'check' | 'render', argv: string[]): number {
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log(help)
    return 0
  }
  const [input, output, flag] = argv
  if (!input || !/\.json$/i.test(input) || argv.some(a => a.startsWith('-') && a !== '--force') ||
      (action === 'check' ? argv.length !== 1 :
        !output || !/\.html$/i.test(output) || !(argv.length === 2 || (argv.length === 3 && flag === '--force')))) {
    console.error(help)
    return 2
  }
  try {
    const atlas = parseAtlas(JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/, '')))
    const count = atlas.sections.reduce((n, section) => n + section.items.length, 0)
    if (output) {
      const html = renderAtlas(atlas)
      mkdirSync(dirname(output), { recursive: true })
      writeFileSync(output, html, { flag: flag === '--force' ? 'w' : 'wx' })
    }
    console.log(`结构校验通过 · ${count} 条例句${output ? ' → ' + output : ''}`)
    return 0
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new FeuilleError(`${output} 已存在，若要重建请显式指定 --force`)
    }
    throw new FeuilleError(`${input}：${error instanceof Error ? error.message : String(error)}`)
  }
}
