// objective-news.test.ts —— 12 语客观新闻产线的门禁（挂进 `pnpm verify`）
//
// 覆盖：
//   1. 判据反向验证（check_news selftest：好数据放行 + 15 个凿洞逐个被抓）
//   2. 信源注册表 lint（12 语顺序、locale 有 manifest、每国 ≥1 源、立场合法、id 唯一）
//   3. 抓取层（夹具喂入，不联网）：时窗 24h / GNews 标题清洗 / 失败 count=null
//   4. 客观性判据：数字对账、信源视角判定、留白口径
//   5. 聚类纯函数
import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { selftest } from '../scripts/check_news.mjs'
import {
  LANGUAGE_ORDER, LANGUAGES, COUNTRIES, SOURCES,
  STANCE_LABEL, sourcesOf, languageEditions,
} from '../scripts/sources.mjs'
import { fetchAll, cleanGnewsTitle } from '../scripts/fetch.mjs'
import { metaPerspective, degenerate, usableMaterial, displaySummaries, grounded } from '../scripts/objectivity.mjs'
import { clusterItems, sameStory, scoreCluster } from '../scripts/cluster.mjs'
import { renderEdition } from '../scripts/render.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..', '..')

describe('objective-news 判据自检（反向验证）', () => {
  test('好数据放行 + 15 个凿洞全部被抓', () => {
    const r = selftest()
    expect(r.goodOk, '好数据必须 PASS').toBe(true)
    const missed = r.cases.filter((c) => !c.caught).map((c) => c.name)
    expect(missed, `未被抓的凿洞：${missed.join(', ')}`).toEqual([])
    expect(r.cases.length).toBe(15)
    expect(r.allCaught).toBe(true)
  })

  test('判据脚本可单独跑（进程级退出码 0）', async () => {
    const { spawnSync } = await import('node:child_process')
    const res = spawnSync(process.execPath, ['--import', 'tsx', join(HERE, '..', 'scripts', 'check_news.mjs')], { encoding: 'utf8' })
    expect(res.status, res.stdout + res.stderr).toBe(0)
    expect(res.stdout).toContain('好数据 PASS')
  })
})

describe('信源注册表 lint', () => {
  test('12 语种顺序 = 规范序去中文 + 末尾意大利语', () => {
    expect(LANGUAGE_ORDER).toEqual(['en', 'de', 'fr', 'es', 'ru', 'el', 'hi', 'ar', 'he', 'ja', 'ko', 'it'])
    expect(languageEditions().length).toBe(12)
  })

  test('每个语种的 locale 都在 languages/ 注册表里且 manifest 自洽', () => {
    for (const lang of LANGUAGE_ORDER) {
      const locale = LANGUAGES[lang].locale
      const manifest = JSON.parse(readFileSync(join(ROOT, 'languages', locale, 'manifest.json'), 'utf8'))
      expect(manifest.locale, lang).toBe(locale)
      expect(manifest.label, lang).toBeTruthy()
      expect(manifest.fontCss, lang).toContain('sans-serif')
    }
  })

  test('每国至少 1 家信源；源 id 唯一；URL 是 http(s)；立场在枚举里', () => {
    const ids = new Set()
    for (const lang of LANGUAGE_ORDER) {
      expect((COUNTRIES[lang] ?? []).length, lang).toBeGreaterThan(0)
      expect((COUNTRIES[lang] ?? []).length, lang).toBeLessThanOrEqual(5)
      for (const co of COUNTRIES[lang]) {
        const list = SOURCES.filter((s) => s.lang === lang && s.cc === co.cc)
        expect(list.length, `${lang}/${co.cc} 无信源`).toBeGreaterThan(0)
      }
    }
    for (const s of SOURCES) {
      expect(ids.has(s.id), `重复 id ${s.id}`).toBe(false)
      ids.add(s.id)
      expect(s.url, s.id).toMatch(/^https?:\/\//)
      expect(Object.hasOwn(STANCE_LABEL, s.stance), `${s.id} 立场非法：${s.stance}`).toBe(true)
      expect(s.note || '').not.toContain('TODO')
    }
    expect(SOURCES.length).toBe(103)
  })

  test('re-take 合规：双语/不足 5 国如实少列（不硬凑）', () => {
    expect(COUNTRIES.hi.length).toBe(1)
    expect(COUNTRIES.he.length).toBe(1)
    expect(COUNTRIES.ja.length).toBe(1)
    expect(COUNTRIES.ko.length).toBe(1)
    expect(COUNTRIES.el.length).toBe(2)
    expect(COUNTRIES.it.length).toBe(3)
    expect(COUNTRIES.en.length).toBe(5)
  })

  test('Google News 兜底源带 kind:gnews 标记且立场是聚合源', () => {
    for (const s of SOURCES) {
      if (s.kind === 'gnews') {
        expect(s.url, s.id).toContain('news.google.com/rss')
        expect(s.stance, s.id).toBe('aggregator')
      }
    }
    expect(sourcesOf('ar').some((s) => s.kind === 'gnews')).toBe(true)
  })
})

describe('抓取层（夹具，不联网）', () => {
  const now = Date.parse('2026-12-21T12:00:00Z')
  const makeRss = (items) => `<?xml version="1.0"?><rss><channel>${items.map((it) => `<item><title>${it.title}</title><link>${it.link}</link><pubDate>${it.date}</pubDate><description><![CDATA[${it.desc ?? ''}]]></description></item>`).join('')}</channel></rss>`
  const mockSource = { id: 'test-src', name: 'Test', lang: 'en', cc: 'US', stance: 'private', weight: 0.9, kind: 'rss', url: 'https://example.org/feed' }

  test('24 小时窗：窗内保留、窗外与无时间戳丢弃并计数', async () => {
    const xml = makeRss([
      { title: 'Fresh story today', link: 'https://example.org/1', date: '2026-12-21T08:00:00Z' },
      { title: 'Old story last week', link: 'https://example.org/2', date: '2026-12-14T08:00:00Z' },
      { title: 'No date story', link: 'https://example.org/3', date: '' },
    ])
    const fetcher = async () => ({ ok: true, status: 200, text: async () => xml })
    const { items, sourceReports } = await fetchAll([mockSource], { windowHours: 24, now, fetcher })
    expect(items.length).toBe(1)
    expect(items[0].title).toBe('Fresh story today')
    expect(items[0].langId).toBe('en')
    expect(sourceReports[0].ok).toBe(true)
    expect(sourceReports[0].count).toBe(1)
    expect(sourceReports[0].droppedUndated).toBe(1)
  })

  test('单源失败不拖垮整批，失败 count=null（不是 0）', async () => {
    const good = mockSource
    const bad = { ...mockSource, id: 'bad-src', url: 'https://example.org/bad' }
    const xml = makeRss([{ title: 'Fresh story today', link: 'https://example.org/1', date: '2026-12-21T08:00:00Z' }])
    const fetcher = async (url) => {
      if (url.includes('bad')) return { ok: false, status: 500, text: async () => '' }
      return { ok: true, status: 200, text: async () => xml }
    }
    const { items, sourceReports } = await fetchAll([good, bad], { windowHours: 24, now, fetcher })
    expect(items.length).toBe(1)
    const rep = sourceReports.find((r) => r.id === 'bad-src')
    expect(rep.ok).toBe(false)
    expect(rep.count).toBeNull()
    expect(rep.error).toContain('500')
  })

  test('空 feed（解析 0 条）判失败不是 0 条成功', async () => {
    const fetcher = async () => ({ ok: true, status: 200, text: async () => '<html>not a feed</html>' })
    const { sourceReports } = await fetchAll([mockSource], { windowHours: 24, now, fetcher, maxItemsPerSource: 5 })
    expect(sourceReports[0].ok).toBe(false)
    expect(sourceReports[0].count).toBeNull()
    expect(sourceReports[0].error).toBe('empty-feed')
  })

  test('GNews 标题尾巴剥离；正文不受影响', () => {
    expect(cleanGnewsTitle('Egypt announces new cabinet - Al Jazeera')).toBe('Egypt announces new cabinet')
    expect(cleanGnewsTitle('No suffix here?')).toBe('No suffix here?')
    expect(cleanGnewsTitle('A - B - C News')).toBe('A - B')
  })
})

describe('客观性判据', () => {
  test('信源视角容器句命中，正经摘要放行', () => {
    expect(metaPerspective('内容为预算案相关分享。').hit).toBe(true)
    expect(metaPerspective('报道聚焦预算争议。').hit).toBe(true)
    expect(metaPerspective('This article discusses the new policy.').hit).toBe(true)
    expect(metaPerspective('OpenAI 发布了新模型。').hit).toBe(false)
    expect(metaPerspective('参议院周一通过了预算案。').hit).toBe(false)
  })

  test('degenerate 识别符号噪声', () => {
    expect(degenerate('>>')).toBe(true)
    expect(degenerate('参议院通过了预算案')).toBe(false)
  })

  test('usableMaterial：容器句不算素材', () => {
    expect(usableMaterial('内容为腾讯云数据库 DBTalk 相关分享。').ok).toBe(false)
    expect(usableMaterial('参议院周一以 52 比 48 通过预算案。').ok).toBe(true)
    expect(usableMaterial('').ok).toBe(false)
  })

  test('grounded：逐字符 / 量级等价 / 量级写错被抓', () => {
    expect(grounded('参议院周一通过了预算案。', 'Senate passes budget bill on Monday').ok).toBe(true)
    expect(grounded('预算是 22 亿。', 'budget is $2.2B').ok).toBe(true)
    expect(grounded('预算为 177 亿。', '177-Billion parameter model').ok).toBe(false)
    expect(grounded('今年通过了 12 个国家。', 'passed in December').ok).toBe(false)
  })

  test('grounded 多语种日期/分位/复合量级等价（2026-12-21 修）', () => {
    expect(grounded('12月21日发布', 'alerta para este lunes 21 de diciembre', { langId: 'es' }).ok).toBe(true)
    expect(grounded('12月25日实施', 'с 25 декабря станет платным', { langId: 'ru' }).ok).toBe(true)
    expect(grounded('12月21日', 'lundi 21 décembre', { langId: 'fr' }).ok).toBe(true)
    expect(grounded('总额150万亿日元', '総額150兆円超で調整', { langId: 'ja' }).ok).toBe(true)
    expect(grounded('惠及1000个家庭', '1 000 familles', { langId: 'fr' }).ok).toBe(true)
    expect(grounded('150万亿日元', '150兆円').ok).toBe(true)
    // 负控制：量级写错仍抓
    expect(grounded('177 亿参数', '177-Billion parameter').ok).toBe(false)
    // 负控制：月份不对仍然抓
    expect(grounded('12 月', 'декабрь', { langId: 'fr' }).ok).toBe(false)
  })

  test('displaySummaries：不合格摘要返回空串（留白）', () => {
    expect(displaySummaries({ summaryNative: 'ok text', summaryZh: '内容为预算案相关报道。' })).toEqual({ native: 'ok text', zh: '' })
    expect(displaySummaries({ summaryNative: '>>', summaryZh: null })).toEqual({ native: '', zh: '' })
  })

  test('中文对照完整口径：摘要不合格退回中文标题直译', () => {
    expect(displaySummaries({ summaryZh: null, titleZh: '参议院通过预算案' })).toEqual({ native: '', zh: '参议院通过预算案' })
    expect(displaySummaries({ summaryZh: '参议院通过预算案。', titleZh: '参议院通过预算案' }).zh).toBe('参议院通过预算案。')
    expect(displaySummaries({ summaryZh: '内容为报道。', titleZh: '参议院通过预算案' }).zh).toBe('参议院通过预算案')
  })
})

describe('聚类纯函数', () => {
  const base = { langId: 'en', cc: 'US', weight: 0.9, publishedAt: '2026-12-21T08:00:00Z' }
  test('跨源同一事件聚成一条，记 also 与 weightSum', () => {
    const items = [
      { ...base, id: 's1:1', sourceId: 's1', sourceName: 'S1', url: 'https://a/1', title: 'Senate approves budget bill after long debate' },
      { ...base, id: 's2:1', sourceId: 's2', sourceName: 'S2', url: 'https://b/1', title: 'Senate approves budget bill after long debate', weight: 0.8 },
      { ...base, id: 's3:1', sourceId: 's3', sourceName: 'S3', url: 'https://c/1', title: 'Earthquake strikes northern coast overnight' },
    ]
    const { clusters, dropped } = clusterItems(items)
    expect(clusters.length).toBe(2)
    expect(dropped).toBe(1)
    expect(clusters[0].also.length).toBe(1)
    expect(clusters[0].also[0].sourceName).toBe('S2')
  })

  test('不同语种不合并；日语用二元组相似度', () => {
    expect(sameStory({ langId: 'en', title: 'Budget approved by senate' }, { langId: 'de', title: 'Budget approved by senate' })).toBe(false)
    expect(sameStory(
      { langId: 'ja', title: '参院が予算案を可決しました' },
      { langId: 'ja', title: '参院が予算案を可決しました' },
    )).toBe(true)
    expect(sameStory(
      { langId: 'ja', title: '参院が予算案を可決しました' },
      { langId: 'ja', title: '地震が北部の海岸を襲いました' },
    )).toBe(false)
  })

  test('打分：跨源覆盖与时效更高者得分高', () => {
    const fresh = { weight: 0.8, weightSum: 1.6, also: [{}, {}], publishedAt: '2026-12-21T10:00:00Z' }
    const stale = { weight: 0.8, weightSum: 0.8, also: [], publishedAt: '2026-12-21T01:00:00Z' }
    expect(scoreCluster(fresh, { now: Date.parse('2026-12-21T11:00:00Z') })).toBeGreaterThan(scoreCluster(stale, { now: Date.parse('2026-12-21T11:00:00Z') }))
  })

  test('高权重条目取代代表时，原代表进 also 且新代表不重复出现在 also', () => {
    const items = [
      { ...base, id: 's1:1', sourceId: 's1', sourceName: 'Low', url: 'https://a/1', title: 'Senate approves budget bill after long debate', weight: 0.5 },
      { ...base, id: 's2:1', sourceId: 's2', sourceName: 'High', url: 'https://b/1', title: 'Senate approves budget bill after long debate', weight: 1.5 },
    ]
    const { clusters } = clusterItems(items)
    expect(clusters).toHaveLength(1)
    expect(clusters[0].sourceId).toBe('s2')
    expect(clusters[0].also.map((a) => a.sourceId)).toEqual(['s1'])
  })

  test('renderEdition 注入 languages/*/manifest.json 的 fontCss 字体栈', () => {
    const html = renderEdition(
      { date: '2026-12-21', windowHours: 24, nowMs: Date.parse('2026-12-21T12:00:00Z') },
      {
        langId: 'ar', locale: 'ar-SA', nativeName: 'العربية', pageFile: 'news-ar-SA.html',
        counts: { items: 0, sourcesOk: 0, sourcesTotal: 0 }, countries: [], sources: [],
      },
    )
    const arManifest = JSON.parse(readFileSync(join(ROOT, 'languages', 'ar-SA', 'manifest.json'), 'utf8'))
    expect(html).toContain(`font-family:${arManifest.fontCss}`)
  })
})
