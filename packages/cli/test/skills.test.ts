import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { data } from '@feuille/core'
import { main, usage } from '../src/main.js'

afterEach(() => { vi.restoreAllMocks() })

it('帮助按组显示可运行命令，原型属性不是路由', async () => {
  expect(usage('skill')).toContain('feuille skill find')
  expect(usage('skill')).not.toContain('feuille grammar render')
  expect(await main(['grammar', '--help'])).toBe(0)
  expect(await main(['constructor'])).toBe(2)
})

it('真实命令返回可解析的目录与契约，区分无结果、未知技能、参数错误', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const result = () => JSON.parse(String(log.mock.calls.at(-1)?.[0]))
  expect(await main(['skill', 'list', '--json'])).toBe(0)
  expect(result()).toContainEqual(expect.objectContaining({ name: 'grammar-atlas' }))
  expect(await main(['skill', 'find', '时态', '--json'])).toBe(0)
  expect(result()).toHaveLength(1)
  expect(await main(['skill', 'show', result()[0].name, '--json'])).toBe(0)
  expect(result().path).toBe('skills/grammar-atlas/SKILL.md')
  expect(result().contract).toContain('pair')
  expect(await main(['skill', 'find', 'never-found-000', '--json'])).toBe(1)
  expect(result()).toEqual([])
  expect(await main(['skill', 'show', '../invalid'])).toBe(1)
  expect(await main(['skill', 'find'])).toBe(2)
  expect(await main(['skill', 'list', '--unknown'])).toBe(2)
})

it('只读校验、落盘、拒绝覆盖、显式重建、校验失败保留旧文件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'grammar-cli-'))
  try {
    const input = join(data.ROOT, 'skills/grammar-atlas/assets/example/progressive.json')
    const output = join(dir, '子目录', '语法.html')
    expect(await main(['grammar', 'check', input])).toBe(0)
    expect(existsSync(output)).toBe(false)
    const args = ['grammar', 'render', input, output]
    expect(await main(args)).toBe(0)
    const html = readFileSync(output, 'utf8')
    expect(html).toContain('She is reading a book.')
    writeFileSync(output, '保留')
    expect(await main(args)).toBe(1)
    expect(readFileSync(output, 'utf8')).toBe('保留')
    expect(await main([...args, '--force'])).toBe(0)
    expect(readFileSync(output, 'utf8')).toBe(html)
    const bad = join(dir, 'bad.json')
    writeFileSync(bad, '{}')
    expect(await main(['grammar', 'render', bad, output, '--force'])).toBe(1)
    expect(readFileSync(output, 'utf8')).toBe(html)
    expect(await main(['grammar', 'render', input, input, '--force'])).toBe(2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
