import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT } from '../src/data.js'
import { findSkills, loadSkills, parseSkill } from '../src/skill_catalog.js'

const name = 'grammar-atlas'
const source = readFileSync(join(ROOT, 'skills', name, 'SKILL.md'), 'utf8')
const cards = loadSkills()
const names = (query: string) => findSkills(cards, query).map(c => c.name)

describe('技能卡片与用途检索', () => {
  it('读取实际目录，Windows 换行和 BOM 不改变契约', () => {
    const card = parseSkill('\uFEFF' + source.replaceAll('\n', '\r\n'), name)
    expect(card).toEqual(cards.find(c => c.name === name))
    expect(card.acceptance).toContain('双向编号')
    expect(card.boundary).toContain('multilingual-series')
    for (const row of cards) expect(names(row.example)).toContain(row.name)
  })

  it('只匹配正向任务，全部关键词均需命中', () => {
    expect(names('语法')).toEqual([name])
    expect(names('ＧＲＡＭＭＡＲ tense')).toEqual([name])
    expect(names('跟读 短语')).toEqual(['multilingual-series'])
    expect(names('ai 周报')).toEqual(['ai-daily'])
    expect(names('AI日报')).toEqual(['ai-daily'])
    expect(names('实际投稿')).toEqual([])
    expect(names('   ')).toEqual([])
  })

  it.each([
    ['name: grammar-atlas', 'name: unknown', '目录名'],
    ['Not for', 'Excluded', 'Not for'],
    ['## 边界', '### 边界', '边界'],
    ['- 验收：', '- 交付：', '交付'],
    ['pnpm exec feuille', 'uv run feuille', '旧命令'],
  ])('拒绝无效卡片 %s', (before, after, reason) => {
    expect(() => parseSkill(source.replace(before, after), name)).toThrow(reason)
  })

  it('缺少 SKILL.md 的目录不能被忽略', () => {
    const root = mkdtempSync(join(tmpdir(), 'skill-index-'))
    try {
      mkdirSync(join(root, 'skills', 'incomplete'), { recursive: true })
      expect(() => loadSkills(root)).toThrow(/incomplete.*SKILL.md/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
