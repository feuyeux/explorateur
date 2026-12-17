import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { ROOT } from '../src/data.js'
import { parseAtlas } from '../src/grammar/schema.js'
import { renderAtlas } from '../src/grammar/render.js'

const fixture = readFileSync(join(ROOT, 'skills/grammar-atlas/assets/example/progressive.json'), 'utf8')
const sample = () => JSON.parse(fixture)

describe('语法图谱', () => {
  it('非连续对齐、自然语序、读音、无对应的虚词及振假名', () => {
    const html = renderAtlas(parseAtlas(sample()))
    expect(html).toContain('She is reading a book.')
    expect(html).toContain('彼女は本を読んでいる。')
    expect(html).toContain('她正在看书。')
    expect(html).toContain('<ruby>読<rt>よ</rt></ruby>ん')
    expect(html.match(/data-pair="2"/g)).toHaveLength(5)
    expect(html).not.toMatch(/https?:\/\//)
  })

  it('多场景与语种短码可用，RTL 方向取自注册表，文本不作为 HTML 执行', () => {
    const input = sample()
    const item = input.items[0]
    item.langCode = 'ar'
    item.example.native[0].text = 'هي'
    item.example.native[0].gloss = '</small><script>alert(1)</script>'
    const atlas = parseAtlas({ title: '<test>', theaterScenarios: [input, sample()] })
    const html = renderAtlas(atlas)
    expect(html).toContain('lang="ar-SA" dir="rtl"')
    expect(html).toContain('&lt;test&gt;')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html.match(/<article>/g)).toHaveLength(4)
  })

  const invalidCases: [string, (input: ReturnType<typeof sample>) => void][] = [
    ['中文缺配对', x => { x.items[0].example.zh[1].pair = 99 }],
    ['原文缺配对', x => { x.items[0].example.zh.push({ text: '错', role: 'obj', pair: 99 }) }],
    ['pair 需要正整数', x => { x.items[0].example.native[0].pair = null }],
    ['语种未知', x => { x.items[0].langCode = 'zh' }],
    ['语法角色', x => { x.items[0].example.native[0].role = 'constructor' }],
    ['rubyParts 与原文', x => { x.items[1].example.native[0].text = '彼は' }],
    ['gloss', x => { x.items[0].example.native[0].gloss = ' ' }],
    ['非空数组', x => { x.items = [] }],
  ]
  it.each(invalidCases)('拒绝无效图谱 %s', (reason, mutate) => {
    const data = sample()
    mutate(data)
    expect(() => parseAtlas(data)).toThrow(reason)
  })

  it('执行页面脚本，验证双向点选、跨例隔离、键盘取消', () => {
    const html = renderAtlas(parseAtlas(sample()))
    class Key extends EventTarget {
      active = false
      pressed = ''
      classList = { toggle: (_: string, state: boolean) => { this.active = state } }
      setAttribute(_: string, value: string) { this.pressed = value }
      constructor(readonly dataset: { pair: string }) { super() }
    }
    const articles = [...html.matchAll(/<article>([\s\S]*?)<\/article>/g)].map(match => {
      const keys = [...match[1]!.matchAll(/data-pair="(\d+)"/g)].map(m => new Key({ pair: m[1]! }))
      return { querySelectorAll: () => keys, keys }
    })
    const document = Object.assign(new EventTarget(), { querySelectorAll: () => articles })
    runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)![1]!, { document })
    const first = articles[0]!.keys.filter(k => k.dataset.pair === '2')
    expect(first).toHaveLength(3)
    first.at(-1)!.dispatchEvent(new Event('click'))
    expect(first.every(k => k.active && k.pressed === 'true')).toBe(true)
    expect(articles[1]!.keys.some(k => k.active)).toBe(false)
    document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }))
    expect(first.every(k => !k.active && k.pressed === 'false')).toBe(true)
    first[0]!.dispatchEvent(new Event('focus'))
    expect(first.at(-1)!.active).toBe(true)
  })
})
