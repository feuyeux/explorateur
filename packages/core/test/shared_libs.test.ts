// shared_libs.test.ts — 从多 skill 上收至 @feuille/core library 的共用原语反向验证。
// 覆盖：core.html / core.feed / core.llm / core.grounding / core.cluster / core.preview /
// core.facts / core.dsp.writeWav / core.manifest.parseH2Copy。
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { cluster, dsp, facts, feed, grounding, html, llm, manifest, preview } from '../src/index.js'

const tmpDirs: string[] = []
function makeTmp(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix))
  tmpDirs.push(d)
  return d
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('core.html', () => {
  it('escapeHtml 转义五类字符；extractLinks 解码实体；clipText 单行截断；isoWeek 精确', () => {
    expect(html.escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
    expect(html.extractLinks('<a href="https://a.test/?x=1&amp;y=2">ok</a>')).toEqual(['https://a.test/?x=1&y=2'])
    expect(html.clipText('hello   world', 8)).toBe('hello w…')
    expect(html.clipText('short', 10)).toBe('short')
    expect(html.isoWeek('2026-12-21')).toBe('2026-W52')
    expect(html.PLACEHOLDERS).toContain('TODO')
    expect(html.isMainModule('file:///nope', undefined)).toBe(false)
  })
})

describe('core.feed（解析 + 并行抓源）', () => {
  it('parseFeed 解析 RSS 与 Atom，htmlToText 两轮剥标签解实体', () => {
    const rss = `<rss><channel><item><title>A &amp; B</title><link>https://x.test/1</link>
      <pubDate>Mon, 21 Dec 2026 08:00:00 GMT</pubDate>
      <description>&lt;div&gt;Hello &lt;b&gt;world&lt;/b&gt; 点击查看原文&lt;/div&gt;</description></item></channel></rss>`
    const items = feed.parseFeed(rss)
    expect(items).toHaveLength(1)
    expect(items[0]!.title).toBe('A & B')
    expect(items[0]!.summary).toBe('Hello world')
    expect(feed.itemId('s1', 'https://x.test/1?utm_source=x')).toBe('s1:https://x.test/1')
  })

  it('fetchSources：单源失败 count=null 不拖垮整批；空 feed 按 emptyIsError 判失败', async () => {
    const now = Date.parse('2026-12-21T12:00:00Z')
    const rssOk = `<rss><channel><item><title>Fresh</title><link>https://a.test/1</link>
      <pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate><description>Body</description></item></channel></rss>`
    const res = await feed.fetchSources(
      [
        { id: 'ok', name: 'OK', url: 'https://ok.test/rss' },
        { id: 'empty', name: 'Empty', url: 'https://empty.test/rss' },
        { id: 'boom', name: 'Boom', url: 'https://boom.test/rss' },
      ],
      {
        windowHours: 24,
        now,
        emptyIsError: true,
        retries: 0,
        fetcher: async (u) => {
          if (u.includes('boom')) throw new Error('network down')
          if (u.includes('empty')) return { text: '<rss><channel></channel></rss>', contentType: 'text/xml' }
          return { text: rssOk, contentType: 'text/xml' }
        },
        buildItem: (r, s) => ({ id: feed.itemId(s.id, r.url), title: r.title, url: r.url }),
      },
    )
    expect(res.items).toHaveLength(1)
    expect(res.sources.find((s) => s.id === 'ok')).toMatchObject({ ok: true, count: 1 })
    expect(res.sources.find((s) => s.id === 'empty')).toMatchObject({ ok: false, count: null, error: 'empty-feed' })
    expect(res.sources.find((s) => s.id === 'boom')).toMatchObject({ ok: false, count: null })
  })
})

describe('core.llm', () => {
  it('loadDotEnv + extractJsonArray + extractJsonObject（带围栏与杂文都能抠出）', () => {
    const d = makeTmp('core-llm-')
    writeFileSync(join(d, '.env'), '# comment\nLLM_FUYAO_BASE_URL="https://gw.test"\nLLM_FUYAO_API_KEY=\'k1\'\n', 'utf8')
    const env = llm.loadDotEnv(d)
    expect(env['LLM_FUYAO_BASE_URL']).toBe('https://gw.test')
    expect(env['LLM_FUYAO_API_KEY']).toBe('k1')
    expect(llm.extractJsonArray('prefix\n```json\n[{"a":1}]\n```\nsuffix')).toEqual([{ a: 1 }])
    expect(llm.extractJsonObject('```json\n{"k":"v"}\n```')).toEqual({ k: 'v' })
    expect(llm.extractJsonArray('not json')).toBeNull()
    expect(llm.extractJsonObject('[1,2]')).toBeNull()
  })
})

describe('core.grounding（12 语种精确对账 + 客观性）', () => {
  it('量级等值放行、错量级必抓；按出现位置豁免月份', () => {
    expect(grounding.grounded('融资 22 亿美元', 'Raised $2.2B in round').ok).toBe(true)
    expect(grounding.grounded('150万亿日元', '150兆円規模', { langId: 'ja' }).ok).toBe(true)
    expect(grounding.grounded('3.49万', '34,9 тыс.', { langId: 'ru' }).ok).toBe(true)
    expect(grounding.grounded('177 亿参数', '177-Billion-Parameter model').ok).toBe(false)
    // 同文本里「12月」真月份豁免，但编造的「12个国家」必须被抓
    const r = grounding.grounded('将于12月在12个国家发布', 'Launches in December')
    expect(r.ok).toBe(false)
    expect(r.missing).toEqual(['12'])
    expect(grounding.grounded('1—11月销量上涨', 'в январе-ноябре рост', { langId: 'ru' }).ok).toBe(true)
  })

  it('metaPerspective 抓载体视角、放行正面事实叙述', () => {
    expect(grounding.metaPerspective('内容为数据库分享').hit).toBe(true)
    expect(grounding.metaPerspective('OpenAI 发布了新模型').hit).toBe(false)
    expect(grounding.degenerate('...!')).toBe(true)
    expect(grounding.usableMaterial('内容围绕智能体').ok).toBe(false)
  })
})

describe('core.cluster（含高权重代表替换防回归）', () => {
  it('高权重条目替换代表时：原代表进 also[]，新代表绝不进自己的 also[]', () => {
    const items = [
      { title: 'Central bank holds interest rates steady today', url: 'https://low.test/1', sourceId: 'low', sourceName: 'Low', weight: 0.5, langId: 'en' },
      { title: 'Central bank holds interest rates steady today', url: 'https://high.test/1', sourceId: 'high', sourceName: 'High', weight: 1.5, langId: 'en' },
    ]
    const { clusters, dropped } = cluster.clusterStories(items, { groupKey: (x) => x.langId })
    expect(dropped).toBe(1)
    expect(clusters).toHaveLength(1)
    const lead = clusters[0]!
    expect(lead.sourceId).toBe('high')
    expect(lead.url).toBe('https://high.test/1')
    expect(lead.also).toEqual([{ url: 'https://low.test/1', sourceId: 'low', sourceName: 'Low' }])
    expect(lead.also.some((x) => x.url === lead.url)).toBe(false)
  })
})

describe('core.preview', () => {
  it('cleanPreviewDir 只清 .png 与 _*.html，保留用户文件', () => {
    const d = makeTmp('core-preview-')
    writeFileSync(join(d, 'index.png'), 'x')
    writeFileSync(join(d, '_probe.html'), 'x')
    writeFileSync(join(d, 'notes.txt'), 'keep')
    writeFileSync(join(d, 'report.html'), 'keep')
    preview.cleanPreviewDir(d)
    expect(existsSync(join(d, 'index.png'))).toBe(false)
    expect(existsSync(join(d, '_probe.html'))).toBe(false)
    expect(existsSync(join(d, 'notes.txt'))).toBe(true)
    expect(existsSync(join(d, 'report.html'))).toBe(true)
  })
})

describe('core.facts（三种 facts.json 形态统一抽取）', () => {
  it('同时支持平铺对象、music-facts/v1 numbers[] 与 tech-explainer 数组', () => {
    const flat = facts.extractFactNumbers({ facts: { goals: 3, score: '2-1', rank: 4 } })
    expect([...flat].sort()).toEqual(['1', '2', '3', '4'])
    const music = facts.extractFactNumbers({
      $schema: 'music-facts/v1',
      numbers: [{ key: 'year', value: 1893 }, { key: 'tempo', value: 132 }],
    })
    expect([...music].sort()).toEqual(['132', '1893'])
    const explainer = facts.extractFactNumbers([
      { id: 'f1', value: '128K', beats: ['b01'], source: 'paper' },
      { id: 'f2', value: '3.5x', beats: ['b02'], source: 'bench' },
    ])
    expect([...explainer].sort()).toEqual(['128', '3.5'])
  })
})

describe('core.dsp.writeWav + core.manifest.parseH2Copy', () => {
  it('writeWav 落盘后 readWav 完整还原采样率、声道与 PCM', () => {
    const d = makeTmp('core-wav-')
    const p = join(d, 'sub', 'tone.wav')
    const pcm = Buffer.alloc(1600, 0x11)
    dsp.writeWav(p, pcm, { sampleRate: 24000, channels: 1 })
    const info = dsp.readWav(p)
    expect(info.sampleRate).toBe(24000)
    expect(info.channels).toBe(1)
    expect(Buffer.compare(info.data, pcm)).toBe(0)
  })

  it('parseH2Copy 直接解析 publish-copy 的 H2 发布词（无需胶水转换）', () => {
    const md = [
      '# 抖音发布词',
      '## 标题（30 字内）',
      '法语里的常见表达怎么说？',
      '## 正文',
      '为什么法语里总听见这句话？一分钟听懂六种语境。',
      '## 话题标签',
      '#法语学习 #多语种',
      '## 发布贴士',
      '首帧做封面',
    ].join('\n')
    const rec = manifest.parseH2Copy(md, { isText: true, order: 1, lang: '多语种', locale: 'fr-FR' })
    expect(rec.title).toBe('法语里的常见表达怎么说？')
    expect(rec.topics).toEqual(['法语学习', '多语种'])
    expect(rec.hook).toBe('question')
    expect(rec.titleChars).toBe([...rec.title].length)
    expect(() => manifest.parseH2Copy('## 标题\n只有标题', { isText: true })).toThrow()
  })
})
