import { languageManifests } from '../data.js'
import { FeuilleError } from '../errors.js'

export const roles = {
  subj: '主语', obj: '宾语', mod: '修饰／虚词', time: '时间', tense: '时体', verb: '动词', punct: '标点',
}
export interface Token {
  text: string
  role: keyof typeof roles
  pair: number | null
  gloss?: string
  pron?: string
  rubyParts?: { t: string, r?: string }[]
  join: boolean
}

function fail(path: string, why: string): never {
  throw new FeuilleError(`${path}：${why}`)
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, '需要对象')
  return value as Record<string, unknown>
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value) || !value.length) fail(path, '需要非空数组')
  return value
}

function string(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) fail(path, '需要非空文本')
  return value
}

function optional(value: unknown, path: string) {
  return value === undefined ? undefined : string(value, path)
}

function parseTokens(value: unknown, side: 'native' | 'zh', base: string): Token[] {
  return array(value, base + '.' + side).map((raw, i) => {
    const path = `${base}.${side}[${i}]`
    const token = object(raw, path)
    const text = string(token.text, path + '.text')
    const role = string(token.role, path + '.role')
    if (!Object.hasOwn(roles, role)) fail(path, '未知语法角色 ' + role)
    const pair = token.pair
    if (role === 'punct') {
      if (pair != null || !/^\p{P}+$/u.test(text)) fail(path, '标点不可编号，且只能含标点符号')
    } else if (!(role === 'mod' && pair === null)) {
      if (typeof pair !== 'number' || !Number.isSafeInteger(pair) || pair <= 0) fail(path, 'pair 需要正整数')
    }
    const gloss = side === 'native' && role !== 'punct'
      ? string(token.gloss, path + '.gloss') : optional(token.gloss, path + '.gloss')
    if (token.join !== undefined && typeof token.join !== 'boolean') fail(path, 'join 需要布尔值')
    const ruby = optional(token.ruby, path + '.ruby')
    let rubyParts: Token['rubyParts'] = ruby ? [{ t: text, r: ruby }] : undefined
    if (token.rubyParts !== undefined) {
      if (ruby) fail(path, 'ruby 和 rubyParts 只能选一个')
      rubyParts = array(token.rubyParts, path + '.rubyParts').map((part, j) => {
        const at = `${path}.rubyParts[${j}]`
        const p = object(part, at)
        return { t: string(p.t, at + '.t'), r: optional(p.r, at + '.r') }
      })
      if (rubyParts.map(p => p.t).join('') !== text) fail(path, 'rubyParts 与原文不一致')
    }
    return {
      text, role: role as Token['role'], pair: typeof pair === 'number' ? pair : null,
      gloss, join: token.join === true, pron: optional(token.pron, path + '.pron'), rubyParts,
    }
  })
}

function resolveLanguage(code: string, path: string) {
  const languages = languageManifests()
  const matches = Object.keys(languages).filter(locale =>
    locale === code || locale.split('-')[0] === code)
  if (matches.length !== 1) fail(path, '语种未知或有歧义，请指定注册表地区码：' + code)
  const locale = matches[0]!
  const { dir, fontCss } = languages[locale]
  if (dir !== 'ltr' && dir !== 'rtl') fail(path, '注册表方向无效')
  return { locale, dir: String(dir), font: string(fontCss, path + '.fontCss') }
}

function parseItem(raw: unknown, path: string) {
  const item = object(raw, path)
  const language = resolveLanguage(string(item.langCode, path + '.langCode'), path)
  const example = object(item.example, path + '.example')
  const native = parseTokens(example.native, 'native', path + '.example')
  const zh = parseTokens(example.zh, 'zh', path + '.example')
  const ids = (tokens: Token[]) => new Set(tokens.flatMap(t => t.pair === null ? [] : [t.pair]))
  const left = ids(native)
  const right = ids(zh)
  for (const id of left) if (!right.has(id)) fail(path, `中文缺配对 ${id}`)
  for (const id of right) if (!left.has(id)) fail(path, `原文缺配对 ${id}`)
  if (!left.size) fail(path, '至少需要一组有效配对')
  return { language, label: string(item.langLabel, path + '.langLabel'), native, zh }
}

export function parseAtlas(raw: unknown) {
  const root = object(raw, 'atlas')
  const title = string(root.title, 'title')
  const single = root.theaterScenarios === undefined
  if (!single && root.items !== undefined) fail('atlas', 'items 与 theaterScenarios 只能选一个')
  const scenarios = single ? [root] : array(root.theaterScenarios, 'theaterScenarios')
  const sections = scenarios.map((value, i) => {
    const path = single ? 'atlas' : `theaterScenarios[${i}]`
    const scene = object(value, path)
    return {
      heading: single ? '' : string(scene.title, path + '.title'),
      intro: optional(scene.intro, path + '.intro'),
      items: array(scene.items, path + '.items').map((item, j) => parseItem(item, `${path}.items[${j}]`)),
    }
  })
  return { title, sections }
}

export type Atlas = ReturnType<typeof parseAtlas>
