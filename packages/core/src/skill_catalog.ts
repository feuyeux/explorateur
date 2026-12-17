import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './data.js'
import { FeuilleError } from './errors.js'

export interface SkillCard {
  name: string
  path: string
  purpose: string
  exclusion: string
  example: string
  input: string
  output: string
  acceptance: string
  contract: string
  boundary: string
}

// 本库统一用 name + 折叠 description。明确限制格式，防止把排除项当成搜索词。
export function parseSkill(text: string, directory: string): SkillCard {
  const path = `skills/${directory}/SKILL.md`
  function fail(message: string): never {
    throw new FeuilleError(`${path}：${message}`)
  }
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const header = /^---\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\ndescription: >-?\n((?:  \S[^\n]*\n)+)---\n/.exec(source)
  if (!header) fail('需要 name 与 description: >，说明行缩进两个空格')
  const name = header[1]!
  if (name !== directory) fail(`声明名 ${name} 与目录名不一致`)
  const description = header[2]!.trim().replace(/\n  /g, ' ')
  const [purpose, exclusion, extra] = description.split(/\s*Not for\s+/i)
  if (!purpose?.trim() || !exclusion?.trim() || extra !== undefined) fail('用一处 Not for 分隔用途与边界')
  const body = source.slice(header[0].length)
  if (/\buv\s+run\s+feuille\b/.test(body)) fail('旧命令已退役，请用 pnpm exec feuille')
  const sections = body.split(/^## /m).slice(1)
  function section(title: string): string {
    const matches = sections.filter(s => s.split('\n', 1)[0]!.trim() === title)
    const value = matches[0]?.slice(title.length).trim()
    if (matches.length !== 1 || !value) fail(`需要唯一且非空的「## ${title}」`)
    return value
  }
  const quick = section('快速开始').split('\n')
  function field(label: string): string {
    const prefix = `- ${label}：`
    const lines = quick.filter(s => s.startsWith(prefix))
    const value = lines[0]?.slice(prefix.length).trim()
    if (lines.length !== 1 || !value) fail(`快速开始需要唯一且非空的「${prefix}」`)
    return value
  }
  section('代码归属')
  return {
    name, path, purpose, exclusion,
    example: field('示例'), input: field('输入'), output: field('交付'), acceptance: field('验收'),
    contract: section('前置输入契约'), boundary: section('边界'),
  }
}

export function loadSkills(root = ROOT): SkillCard[] {
  const dir = join(root, 'skills')
  try {
    const names = readdirSync(dir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
      .map(entry => entry.name).sort()
    if (!names.length) throw new FeuilleError(`${dir} 下没有技能`)
    return names.map(name => parseSkill(readFileSync(join(dir, name, 'SKILL.md'), 'utf8'), name))
  } catch (error) {
    if (error instanceof FeuilleError) throw error
    throw new FeuilleError(`技能目录读取失败：${String(error)}`)
  }
}

export function findSkills(cards: SkillCard[], query: string): SkillCard[] {
  const terms = query.normalize('NFKC').trim().toLowerCase().split(/\s+/)
  if (!terms[0]) return []
  return cards.filter(card => {
    const text = [card.name, card.purpose, card.example].join(' ').normalize('NFKC').toLowerCase()
      .replace(/(?<=[a-z0-9])\s+(?=\p{Script=Han})/gu, '')
    return terms.every(term => text.includes(term))
  })
}

const help = '用法：feuille skill list | find <关键词…> | show <技能名>  [--json]'

export function run(action: 'list' | 'find' | 'show', argv: string[]): number {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(help)
    return 0
  }
  const args = argv.filter(s => s !== '--json')
  if (args.some(s => s.startsWith('-') || !s.trim()) ||
      (action === 'list' ? args.length !== 0 : action === 'show' ? args.length !== 1 : !args.length)) {
    console.error(help)
    return 2
  }
  const cards = loadSkills()
  const json = argv.includes('--json')
  if (action === 'show') {
    const card = cards.find(s => s.name === args[0])
    if (!card) throw new FeuilleError(`找不到技能 ${args[0]}，请用 feuille skill list 查看名称`)
    console.log(json ? JSON.stringify(card, null, 2) : [
      card.path, card.purpose, '不适用：' + card.exclusion, '示例：' + card.example,
      '输入：' + card.input, '交付：' + card.output, '验收：' + card.acceptance,
      '\n## 前置输入契约\n' + card.contract, '\n## 边界\n' + card.boundary,
    ].join('\n'))
    return 0
  }
  const matches = action === 'find' ? findSkills(cards, args.join(' ')) : cards
  const rows = matches.map(({ name, path, purpose }) => ({ name, path, purpose }))
  if (json) console.log(JSON.stringify(rows, null, 2))
  else if (rows.length) console.log(rows.map(s => `${s.name.padEnd(31)} ${s.purpose}`).join('\n'))
  else console.error('无匹配技能，请缩短关键词或用 feuille skill list 查看全部。')
  return rows.length ? 0 : 1
}
