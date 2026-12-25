// ai-daily.test.ts —— AI 日报产线的门禁（挂进 `pnpm verify`）
//
// 为什么单独挂进仓库门禁：这套产线自己带判据（check_daily.mjs），
// 但**判据自己也要被验**——改了判据逻辑而没人跑，反向验证就只是文档里的一句话。
// 这里把它挂进 vitest：改坏当场红，不用等交付前才有人跑。
//
// 覆盖三段：
//   1. 判据的反向验证（好数据放行 + 八个凿洞逐个被抓）
//   2. 抓取层：RSS/Atom/JSON 解析、时间窗、失败隔离
//   3. 分栏与改写层：关键词分栏、跨源聚类、数字对账
//
// **不联网**：抓取层用夹具喂进去，实跑那步由 build_daily.mjs 负责。
import { describe, expect, test } from 'vitest'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { selftest } from '../scripts/check_daily.mjs'
import { parseFeed, parseJson, itemId, normalize, htmlToText, normalizeQuotes, SUMMARY_CAP } from '../scripts/fetch.mjs'
import { classify, clusterItems, jaccard, normalizeTitle } from '../scripts/classify.mjs'
import { relevance, filterRelevant } from '../scripts/relevance.mjs'
import { grounded, extractJsonArray } from '../scripts/curate.mjs'
import { clip } from '../scripts/render.mjs'
import { SOURCES, SECTIONS, SOURCE_BY_ID } from '../scripts/sources.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
// 脚本在 skill 目录的 scripts/ 下（测试在 test/）
const TOOL_DIR = join(HERE, '..', 'scripts')

describe('ai-daily 判据自检（反向验证）', () => {
  test('好数据放行 + 每个凿洞都被抓', () => {
    const r = selftest()
    expect(r.ok, r.lines.filter((l) => l.startsWith('[FAIL]')).join('\n')).toBe(true)
    expect(r.passed).toBe(r.total)
  })

  test('判据脚本本身可单独跑（进程级退出码）', async () => {
    const { spawnSync } = await import('node:child_process')
    const res = spawnSync(process.execPath, ['--import', 'tsx', join(TOOL_DIR, 'check_daily.mjs')], { encoding: 'utf8' })
    expect(res.status, res.stdout + res.stderr).toBe(0)
    expect(res.stdout).toContain('好数据放行')
  })
})

describe('ai-daily 信源注册表', () => {
  test('信源 id 唯一、栏目合法、URL 可解析', () => {
    const ids = SOURCES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    const secIds = new Set(SECTIONS.map((s) => s.id))
    for (const s of SOURCES) {
      expect(secIds.has(s.section), `${s.id} 的栏目 ${s.section} 不在 SECTIONS 里`).toBe(true)
      expect(s.url.startsWith('https://'), `${s.id} 的 URL 必须是 https`).toBe(true)
      expect(['rss', 'json']).toContain(s.kind)
    }
  })

  test('覆盖面：六个栏目都至少有一家信源（空栏目 = 漏抓，不是「今天没有」）', () => {
    for (const sec of SECTIONS) {
      const n = SOURCES.filter((s) => s.section === sec.id).length
      expect(n, `栏目 ${sec.name} 没有默认信源`).toBeGreaterThan(0)
    }
  })

  test('覆盖面：中英文信源都在（只抓英文 = 覆盖面不全）', () => {
    const langs = new Set(SOURCES.map((s) => s.lang))
    expect(langs.has('zh')).toBe(true)
    expect(langs.has('en')).toBe(true)
  })

  test('每家信源都标了相关性档位 focus（漏标 = 闸门失效，该源会被当成专源全收）', () => {
    for (const s of SOURCES) {
      expect(['ai', 'general'], `${s.id} 的 focus 非法`).toContain(s.focus)
    }
  })
})

describe('ai-daily 相关性闸', () => {
  test('泛科技源：与 AI 无关的稿子被过滤（车展 / 电池 / 基因 / 谜题日历）', () => {
    // 真实样本：2026-12-01 雷峰网与 HN 首页当天送来的内容
    const cases = [
      ['广汽传祺发布「伊甸能量三角」战略', '新能源车与电池技术'],
      ['扛住手榴弹煤炸，广汽弹匣电池3.0刷新"不起火"边界', '电池安全测试'],
      ['Red heads are linked to a mutation that makes them resistant to anesthesia (2024)', 'genetics'],
      ['Advent of Puzzles – An advent calendar with 25 logic puzzles', 'puzzles'],
      ['Why is the keyboard and telephone numbers in a different order? (2020)', 'keyboard'],
    ]
    for (const [title, summary] of cases) {
      const r = relevance({ title, summary }, { focus: 'general' })
      expect(r.ok, `「${title}」不该被收进 AI 日报`).toBe(false)
      expect(r.reason).toBe('not-ai')
    }
  })

  test('泛科技源：命中 AI 词表才收', () => {
    expect(relevance({ title: '空调巨头涌入AI机房，液冷市场要变天？', summary: '' }, { focus: 'general' }).ok).toBe(true)
    expect(relevance({ title: 'AI 应用背后的数据库架构与工程实践', summary: '' }, { focus: 'general' }).ok).toBe(true)
    expect(relevance({ title: '70+ 机器人公司投出其身第一云', summary: '具身智能与智算' }, { focus: 'general' }).ok).toBe(true)
  })

  test('词边界：长词里的 "ai" 不算命中（回归：nationwide 让航班新闻混进版面）', () => {
    // 真实漏网样本：2026-12-01 「Cause of FAA systems failure that grounded
    // flights nationwide identified」——「n-ai-onwide」里的 ai 命中了词表，
    // 于是一条**全美航班停飞的系统故障**新闻被当成 AI 新闻收进了工具应用版。
    // 同一类误收还有「Pal Again – Turn an old iPhone or iPad into a Muse gadget」
    // （Again 里的 ai）。
    const cases = [
      'Cause of FAA systems failure that grounded flights nationwide identified',
      'Pal Again – Turn an old iPhone or iPad into a Muse gadget',
      'We are rolling out a new model training control for Search Services History',
    ]
    for (const title of cases) {
      const r = relevance({ title, summary: '' }, { focus: 'general' })
      expect(r.ok, `「${title}」不该被收进 AI 日报`).toBe(false)
      expect(r.reason).toBe('not-ai')
    }
  })

  test('词边界收紧后仍要收住真 AI 新闻（不许误杀）', () => {
    // 这些是**因为收紧词表而一度会被误杀**的真实条目
    const cases = [
      ['阶跃发布新一代旗舰模型 Step 5！采用稀疏MoE架构，总参约600B', ''],
      ['字节跳动语音合成模型Seed TTS 3.0发布', ''],
      ['模型学会了用户意图，还是记住了房源？Airbnb 的评估引发质疑', ''],
      ['A Visual Guide to Agent Harnesses', ''],
      ['The Emergence of Action Spaces in Reinforcement Learning', ''],
    ]
    for (const [title, summary] of cases) {
      const r = relevance({ title, summary }, { focus: 'general' })
      expect(r.ok, `「${title}」是 AI 新闻，不该被过滤`).toBe(true)
    }
  })

  test('官方 AI 厂商域名：标题再简略也收（不看文字看出处）', () => {
    // 实测：OpenAI 官方博文与 Anthropic CEO 长文的标题里**一个 AI 词都没有**
    const r1 = relevance({
      title: 'People must remain in control of the future',
      summary: '', url: 'https://openai.com/index/people-must-remain-in-control-of-the-future',
    }, { focus: 'general' })
    expect(r1.ok).toBe(true)
    const r2 = relevance({
      title: 'We Must Pace the Frontier, Part 2',
      summary: '', url: 'https://darioamodei.com/post/we-must-pace-the-frontier-part-2',
    }, { focus: 'general' })
    expect(r2.ok).toBe(true)
  })

  test('非 AI 域名不因域名规则放行（域名规则不是万能钥匙）', () => {
    const r = relevance({
      title: 'Some personal blog post about gardening',
      summary: '', url: 'https://example.com/gardening',
    }, { focus: 'general' })
    expect(r.ok).toBe(false)
  })

  test('AI 专源：默认收录（不因为「AI」两个字就漏掉官方发布）', () => {
    expect(relevance({ title: 'People must remain in control of the future', summary: '' }, { focus: 'ai' }).ok).toBe(true)
  })

  test('路由别名不是新模型：OpenRouter 的 `~` 前缀条目被过滤', () => {
    // 真实样本：~google/gemini-hydrogen-latest，description 是 "always redirects to the latest model"
    const r = relevance({ title: '~google/gemini-hydrogen-latest', summary: '上下文 1048576' }, { focus: 'ai' })
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('alias')
  })

  test('SEO 农场仓库被过滤（关键词堆砌模板）', () => {
    const r = relevance({
      title: 'chunkbuffer/gemma-3-local-ai-win64',
      summary: '★ 619 · Gemma 3, Gemma 3 Download Free Windows x64, Gemma 3 Pro Portable Setup Studio Edition, Gemma 3 Local AI',
    }, { focus: 'general' })
    expect(r.ok).toBe(false)
    expect(['seo-farm', 'keyword-stuff']).toContain(r.reason)
  })

  test('批量过滤留痕：过滤掉的条目带原因与链接，不静默丢弃', () => {
    const { kept, filtered } = filterRelevant([
      { id: '1', title: '广汽电池3.0', summary: '', url: 'https://e.com/1', sourceId: 'leiphone', sourceName: 'L' },
      { id: '2', title: 'AI 芯片新品发布', summary: '', url: 'https://e.com/2', sourceId: 'leiphone', sourceName: 'L' },
    ], SOURCE_BY_ID)
    expect(kept).toHaveLength(1)
    expect(filtered).toHaveLength(1)
    expect(filtered[0].url).toBe('https://e.com/1')
    expect(filtered[0].reason).toBe('not-ai')
  })
})

describe('ai-daily 抓取层', () => {
  const RSS = `<?xml version="1.0"?><rss version="2.0"><channel>
    <item>
      <title><![CDATA[OpenAI ships &amp; releases GPT-6.2 Astra]]></title>
      <link>https://example.com/a?utm_source=rss</link>
      <pubDate>Tue, 01 Dec 2026 01:00:00 +0000</pubDate>
      <description><![CDATA[<p>Body text</p>]]></description>
    </item>
    <item>
      <title>Second item</title>
      <link>https://example.com/b</link>
      <pubDate>Mon, 30 Nov 2026 01:00:00 +0000</pubDate>
    </item>
  </channel></rss>`

  test('RSS 解析：CDATA / 实体 / 时间 / 去跟踪参数', () => {
    const items = parseFeed(RSS)
    expect(items).toHaveLength(2)
    expect(items[0].title).toBe('OpenAI ships & releases GPT-6.2 Astra')
    expect(items[0].publishedAt).toBe('2026-12-01T01:00:00.000Z')
    expect(items[0].summary).toBe('Body text')
  })

  test('Atom 解析：link 用 href 属性', () => {
    const atom = `<feed><entry><title>Atom title</title>
      <link href="https://example.com/atom"/>
      <updated>2026-12-01T00:00:00Z</updated>
      <summary>sum</summary></entry></feed>`
    const items = parseFeed(atom)
    expect(items).toHaveLength(1)
    expect(items[0].url).toBe('https://example.com/atom')
    expect(items[0].publishedAt).toBe('2026-12-01T00:00:00.000Z')
  })

  test('坏 XML 不抛，返回空（单源失败不得拖垮整批）', () => {
    expect(parseFeed('<rss><channel><item><title>x')).toEqual([])
    expect(parseFeed('')).toEqual([])
    expect(parseFeed(null)).toEqual([])
  })

  test('JSON 适配器：OpenRouter 的 created 时间戳 → ISO', () => {
    const items = parseJson('openrouter', JSON.stringify({
      data: [{ id: 'vendor/model', created: 1796076157, context_length: 1048576, description: 'd' }],
    }))
    expect(items).toHaveLength(1)
    expect(items[0].url).toBe('https://openrouter.ai/vendor/model')
    expect(items[0].publishedAt).toBe(new Date(1796076157 * 1000).toISOString())
  })

  test('item id 去掉跟踪参数（同一篇文章不因 utm 而算两条）', () => {
    expect(itemId('s', 'https://e.com/a?utm_source=rss')).toBe(itemId('s', 'https://e.com/a'))
    expect(itemId('s', 'https://e.com/a')).not.toBe(itemId('t', 'https://e.com/a'))
  })

  test('缺标题或缺链接的条目判死（不是空条目）', () => {
    const src = { id: 'x', name: 'X', section: 'tool', lang: 'en', weight: 0.5 }
    expect(normalize({ title: '', url: 'https://e.com' }, src)).toBeNull()
    expect(normalize({ title: 't', url: 'not-a-url' }, src)).toBeNull()
    expect(normalize({ title: 't', url: 'https://e.com' }, src)).not.toBeNull()
  })

  test('双重转义的 HTML 必须被洗掉（InfoQ 实战样本）', () => {
    // RSS 里塞的是 &lt;div align=&quot;right&quot;&gt;…&lt;/div&gt;——
    // 单轮「解实体」会把它变成真标签并原样显示在页面上。
    const raw = '&lt;div align=&quot;right&quot;&gt;&lt;a href=&quot;https://www.infoq.cn/article/x&quot;&gt;点击查看原文&lt;/a&gt;&lt;/div&gt; 正文开始'
    const text = htmlToText(raw)
    expect(text).not.toContain('<')
    expect(text).not.toContain('点击查看原文')
    expect(text).toContain('正文开始')
  })

  test('弯引号归一为 ASCII（中文衬线字体里 U+2019 是全角，会渲染成 "Anthropic’ s"）', () => {
    expect(normalizeQuotes('Anthropic’s CEO')).toBe("Anthropic's CEO")
    expect(normalizeQuotes('‘alien science’')).toBe("'alien science'")
    const src = { id: 'x', name: 'X', section: 'tool', lang: 'en', weight: 0.5 }
    const it = normalize({ title: 'Here’s what you need to know', url: 'https://e.com', summary: 'It’s fine' }, src)!
    expect(it.title).toBe("Here's what you need to know")
    expect(it.summary).toBe("It's fine")
  })

  test('摘要超长被截断（中文媒体的 description 是整篇正文）', () => {
    const src = { id: 'x', name: 'X', section: 'tool', lang: 'zh', weight: 0.5 }
    const it = normalize({ title: '标题', url: 'https://e.com', summary: '整'.repeat(5000) }, src)!
    expect(it.summary.length).toBeLessThanOrEqual(SUMMARY_CAP + 1)
    expect(it.summary.endsWith('…')).toBe(true)
  })
})

describe('ai-daily 每源时间窗与配额', () => {
  test('URL 占位符会被替换（{DATE} / {SINCE_UNIX} / {SINCE} / {MIN_STARS}）', async () => {
    const { resolveUrl } = await import('../scripts/fetch.mjs')
    const now = Date.parse('2026-12-01T03:00:00Z')
    const since = new Date(now - 48 * 3600_000)
    const url = resolveUrl({ url: 'https://x/?d={DATE}&s={SINCE}&u={SINCE_UNIX}&m={MIN_STARS}' }, { now, since, minStars: 42 })
    // 2026-11-29T03:00:00Z 的 Unix 秒 = 1795921200（now 减 48 小时）
    expect(url).toBe('https://x/?d=2026-12-01&s=2026-11-29&u=1795921200&m=42')
    expect(Date.parse('2026-11-29T03:00:00Z') / 1000).toBe(1795921200)
  })

  test('单源窗口与条数上限生效（arXiv 一天几十篇，不能一版全是它）', async () => {
    const { fetchAll } = await import('../scripts/fetch.mjs')
    const now = Date.parse('2026-12-01T03:00:00Z')
    const mkFeed = (n, hoursAgo) => `<?xml version="1.0"?><rss version="2.0"><channel>${
      Array.from({ length: n }, (_, i) => `<item><title>Paper ${i}</title><link>https://arxiv.org/abs/${i}</link>
        <pubDate>${new Date(now - hoursAgo * 3600_000).toUTCString()}</pubDate></item>`).join('')
    }</channel></rss>`
    const src = {
      id: 'fake-arxiv', name: 'Fake arXiv', kind: 'rss', url: 'https://example.com/feed',
      section: 'paper', lang: 'en', weight: 0.7, focus: 'ai', windowHours: 72, maxItems: 5,
    }
    const fetcher = async () => ({ ok: true, status: 200, text: async () => mkFeed(20, 2) })
    const { items } = await fetchAll([src], { windowHours: 48, now, fetcher })
    // 20 篇 → 窗口内全中 → 但单源上限砍到 5 篇
    expect(items).toHaveLength(5)
  })

  test('单源窗口放宽只给「日期滞后」的源（arXiv 公布延迟）', async () => {
    const { fetchAll } = await import('../scripts/fetch.mjs')
    const now = Date.parse('2026-12-01T03:00:00Z')
    const feed = (hoursAgo) => `<?xml version="1.0"?><rss version="2.0"><channel>
      <item><title>Delayed paper</title><link>https://arxiv.org/abs/1</link>
      <pubDate>${new Date(now - hoursAgo * 3600_000).toUTCString()}</pubDate></item>
    </channel></rss>`
    const wide = { id: 'w', name: 'W', kind: 'rss', url: 'https://e.com/f', section: 'paper', lang: 'en', weight: 0.7, focus: 'ai', windowHours: 72 }
    const narrow = { id: 'n', name: 'N', kind: 'rss', url: 'https://e.com/f', section: 'paper', lang: 'en', weight: 0.7, focus: 'ai' }
    const fetcher = async () => ({ ok: true, status: 200, text: async () => feed(60) }) // 60 小时前
    const wideRes = await fetchAll([wide], { windowHours: 48, now, fetcher })
    const narrowRes = await fetchAll([narrow], { windowHours: 48, now, fetcher })
    expect(wideRes.items).toHaveLength(1)
    expect(narrowRes.items).toHaveLength(0)
  })
})

describe('ai-daily 分栏与聚类', () => {
  test('关键词分栏：模型 / 论文 / 基建 / 政策 各归各位', () => {
    expect(classify('OpenAI releases new GPT-6 model weights', '', 'tool')).toBe('model')
    expect(classify('New arXiv preprint: benchmark evaluation of reasoning', '', 'tool')).toBe('paper')
    expect(classify('New GPU data center cluster capacity and power', '', 'tool')).toBe('infra')
    expect(classify('EU regulation on export control and compliance', '', 'tool')).toBe('policy')
    expect(classify('Open source GitHub repository released under MIT license', '', 'tool')).toBe('oss')
  })

  test('无命中时回落到信源默认栏目（不猜）', () => {
    expect(classify('Something entirely ambiguous', '', 'paper')).toBe('paper')
  })

  test('英文关键词按词边界匹配（子串匹配会把 fact / transaction 判成政策）', () => {
    // 回归：2026-12-01「Steam Next Fest 因 AI 垃圾取消」这类游戏新闻，
    // 因为 'act' 命中了别处的子串，被判成「政策安全」。
    expect(classify('An exact transaction to interact with capital', '', 'tool')).not.toBe('policy')
    expect(classify('The company announced rapid growth in startup valuations', '', 'tool')).not.toBe('policy')
    // 真正的政策词仍然命中
    expect(classify('EU passes a new law on export control', '', 'tool')).toBe('policy')
  })

  test('只命中一个泛词不改栏（回归：游戏产业新闻靠一个「研究」进了论文版）', () => {
    // 实测 2026-12-01：量子位「AI游戏狂飙后，我在武汉看到了游戏工业新的方向」，
    // 摘要里一个「研究」就把它判进了「论文研究」。
    expect(classify('AI游戏狂飙后，我在武汉看到了游戏工业新的方向', '全球AI前沿研究，又盯上了游戏。', 'model')).toBe('model')
    // 真论文仍然进论文版（命中多个具体词）
    expect(classify('New arXiv preprint: benchmark evaluation of reasoning models', '', 'tool')).toBe('paper')
  })

  test('标题归一化去停用词，大小写与标点不影响', () => {
    expect(normalizeTitle('The New OpenAI Model')).toBe(normalizeTitle('new openai model'))
  })

  test('跨源聚类：同一件事合成一条，其余进 also', () => {
    const items = [
      { id: '1', title: 'OpenAI releases GPT-6.2 Astra model', url: 'https://a.example/1', sourceId: 'a', sourceName: 'A', weight: 0.9, publishedAt: '2026-12-01T00:00:00Z' },
      { id: '2', title: 'OpenAI releases GPT-6.2 Astra model today', url: 'https://b.example/2', sourceId: 'b', sourceName: 'B', weight: 0.7, publishedAt: '2026-12-01T01:00:00Z' },
      { id: '3', title: 'Completely unrelated story about gardening', url: 'https://c.example/3', sourceId: 'c', sourceName: 'C', weight: 0.7, publishedAt: '2026-12-01T01:00:00Z' },
    ]
    const { clusters, dropped } = clusterItems(items)
    expect(clusters).toHaveLength(2)
    expect(dropped).toBe(1)
    const merged = clusters.find((c) => c.also.length === 1)!
    expect(merged.sourceId).toBe('a')   // 权重高的当主条（契约：主条字段摊平，不套 lead 壳）
    expect(merged.also[0].sourceId).toBe('b')
  })

  test('同 URL 必并：同一条被三家转载但标题措辞不同，也只能出现一次', () => {
    // 回归：2026-12-01 实测 OpenAI 同一篇 "People must remain in control of the future"
    // 被 HN / News / Blog 三家收录，标题一字不差 ⇒ 靠标题相似度能并；
    // 但标题措辞不同时（Jaccard < 阈值）就会漏并 ⇒ 同一条落进两个版。
    const items = [
      { id: '1', title: 'People must remain in control of the future', url: 'https://openai.com/index/x', sourceId: 'openai-news', sourceName: 'News', weight: 1.0, publishedAt: '2026-12-01T00:00:00Z' },
      { id: '2', title: 'Anthropic delays model as frontier labs call for limits', url: 'https://openai.com/index/x', sourceId: 'openai-blog', sourceName: 'Blog', weight: 0.9, publishedAt: '2026-12-01T00:00:00Z' },
    ]
    const { clusters } = clusterItems(items)
    expect(clusters).toHaveLength(1)
    expect(clusters[0].also).toHaveLength(1)
  })

  test('Jaccard：不相关的标题相似度为 0', () => {
    expect(jaccard('alpha beta gamma', 'delta epsilon zeta')).toBe(0)
  })
})

describe('ai-daily LLM 改写层', () => {
  test('JSON 数组提取：带 markdown 围栏也能抠出来', () => {
    expect(extractJsonArray('```json\n[{"n":1}]\n```')).toEqual([{ n: 1 }])
    expect(extractJsonArray('前言 [{"n":1}] 后记')).toEqual([{ n: 1 }])
    expect(extractJsonArray('not json')).toBeNull()
  })

  test('数字对账：模型编的数字必须被抓', () => {
    const src = 'OpenAI released GPT-6.2 with 1M context'
    expect(grounded('GPT-6.2 提供 1M 上下文', src).ok).toBe(true)
    const bad = grounded('GPT-6.2 获得 200 亿美元收入', src)
    expect(bad.ok).toBe(false)
    expect(bad.missing).toContain('200')
  })

  test('数字对账：没有数字的改写一律放行', () => {
    expect(grounded('OpenAI 发布新模型', 'anything').ok).toBe(true)
  })

  test('数字对账：跨源合并后的原文才算对账基准（聚类会补来源）', () => {
    // 主条正文里没有这个数字，但共振条目里有 —— 不算编造
    const src = '主条正文 + 共振条目提到 133 万行代码'
    expect(grounded('证明代码达 133 万行', src).ok).toBe(true)
  })

  // ── 量级等价（2026-12-01 实测：8/195 条死于「中文亿/万」对不上「$2.2B」）──
  // 逐字符判账把「22 亿美元」和「$2.2B」判成两个数，于是整条退回原题，
  // 版面上出现一堆英文原题。语义上它们是**同一个数**——判据该放行。
  // 但**量级写错**（177B 说成 177 亿，差 10 倍）必须仍然被抓。

  test('数字对账·好数据放行：中文量级与英文量级是同一个数', () => {
    const cases: Array<[string, string]> = [
      ['估值达 22 亿美元', 'Next-gen CPU startup Nuvacore hits $2.2B valuation'],
      ['参数规模达 1770 亿', 'Millie 2: Streaming a 177-Billion-Parameter Language Model'],
      ['融资 3000 万美元', 'the startup raised $30 million'],
      ['提供 1M 上下文', 'released with 1M context'],
      ['总参数约 600B', '采用稀疏MoE架构，总参约600B'],
    ]
    for (const [zh, src] of cases) {
      const r = grounded(zh, src)
      expect(r.ok, `「${zh}」对「${src}」应判为同一个数（missing=${r.missing.join(',')}）`).toBe(true)
    }
  })

  test('数字对账·好数据放行：千分位与月份名是同一批数字的不同写法', () => {
    expect(grounded('下载量 1,770 次', 'downloads reached 1,770').ok).toBe(true)
    // December ↔ 12 月（翻译等价）
    expect(grounded('将于 12 月推出', 'Amazon starts rolling out AI office tools in December').ok).toBe(true)
  })

  test('数字对账·凿洞必抓：量级写错就是事实错误（差 10 倍）', () => {
    const src = 'Millie 2: Streaming a 177-Billion-Parameter Language Model'
    const bad = grounded('参数规模达 177 亿', src)
    expect(bad.ok).toBe(false)
    expect(bad.missing).toContain('177')
  })

  test('数字对账·不该误报：月份等价只认「月」字，不放开任意数字', () => {
    // 原文提到 December，但模型说的是「12 个国家」——这不是月份，是编造
    const bad = grounded('共有 12 个国家参与', 'announced in December')
    expect(bad.ok).toBe(false)
    expect(bad.missing).toContain('12')
  })

  test('数字对账：逗号不是千分位时按两个数算（3,3 不是 33）', () => {
    // 原文里是「3 … 3」，模型写成「3,3」——旧正则把它黏成一个数字串「3,3」，
    // 逐字符永远对不上，整条被退回。
    expect(grounded('分 3,3 两步', 'the agent takes 3 turns and 3 steps').ok).toBe(true)
  })

  // ── 回归：量级小数位超过量级本身精度不许崩（真实踩过的坑）──
  //
  // scaled() 原来直接用 `pow - fracPart.length` 当 BigInt 指数：小数位数一旦
  // 超过量级本身的精度（比如「千」只有 3 位精度，模型却写了 5 位小数），
  // 指数就是负数，`10n ** 负数` 直接抛 RangeError——这个异常会在 curate()
  // 批量改写时被吞掉（整批标成失败但具体哪条、为什么都丢了），不是优雅降级。
  test('数字对账·不许崩：量级小数位数超过量级精度时不抛异常', () => {
    expect(() => grounded('融资 1.23456千 美元', 'raised a lot')).not.toThrow()
    expect(() => grounded('参数规模 1.23456万', 'a large model')).not.toThrow()
    expect(() => grounded('耗时 1.2345k 秒', 'took a while')).not.toThrow()
  })

  // ── 回归：月份豁免必须按出现位置，不能按数值（真实踩过的坑）──
  //
  // 「将于12月在12个国家同步发布」：第一个 12 紧跟「月」是真月份（原文确实
  // 提到 December，翻译等价，该放行）；第二个 12（个国家）是编造的，原文根本
  // 没提这件事。旧写法 `allowedMonths.has(Number(t.raw))` 只看数值，两个 12
  // 数值相同、原文又真有 December，于是把编造的「12 个国家」也一起放行了。
  test('数字对账·不许误放行：月份等价只豁免紧跟"月"字的那一次，同数值的其他数字仍要被抓', () => {
    const bad = grounded('将于12月在12个国家同步发布', 'The rollout is planned for December across several regions.')
    expect(bad.ok, `应抓到编造的「12个国家」，实际 missing=${bad.missing.join(',')}`).toBe(false)
    expect(bad.missing).toContain('12')
  })

  // ── 预览产物清理（2026-12-01 实测踩坑）──
  // 预览目录留着上一轮的图，人眼核验时打开的可能是旧版面：
  // 那一轮头版已是 195 条，但 `index.png` 还停在上一轮的 190 条。
  test('预览：只清自己产的截图与临时 HTML，别的不碰', async () => {
    const { isPreviewArtifact } = await import('../scripts/preview.mjs')
    expect(isPreviewArtifact('index.png')).toBe(true)
    expect(isPreviewArtifact('p04-tool.s03.png')).toBe(true)
    expect(isPreviewArtifact('_probe.html')).toBe(true)
    expect(isPreviewArtifact('_slice.html')).toBe(true)
    expect(isPreviewArtifact('notes.txt')).toBe(false)
    expect(isPreviewArtifact('index.html')).toBe(false)
    expect(isPreviewArtifact('items.json')).toBe(false)
  })

  test('退化摘要要被识别（素材为空时模型会吐一个 ">"）', async () => {
    const { degenerate } = await import('../scripts/curate.mjs')
    expect(degenerate('>')).toBe(true)
    expect(degenerate('  >  ')).toBe(true)
    expect(degenerate('')).toBe(true)
    expect(degenerate('……')).toBe(true)
    expect(degenerate('已完成迁移。')).toBe(false)
    expect(degenerate('腾讯云数据库 DBTalk 聚焦 AI 应用架构')).toBe(false)
  })
})

describe('ai-daily 信源元数据', () => {
  test('Show HN 的版块前缀不进标题（HN 自己加的标记，不是标题内容）', async () => {
    const { parseJson } = await import('../scripts/fetch.mjs')
    const items = parseJson('hn-show', JSON.stringify({
      hits: [{ title: 'Show HN: I built an AI agent to make a website', url: 'https://e.com/x', created_at: '2026-12-01T00:00:00Z', points: 12, num_comments: 3 }],
    }))
    expect(items[0].title).toBe('I built an AI agent to make a website')
    expect(items[0].summary).toBe('')          // 分数评论数不是正文
    expect(items[0].meta.points).toBe(12)
  })
})

describe('ai-daily 展示层截断', () => {
  test('中文摘要截到 120 字、英文截到 240 字符，详情页贴摘要不贴全文', () => {
    expect(clip('整'.repeat(300), 'zh').length).toBeLessThanOrEqual(121)
    expect(clip('x'.repeat(500), 'en').length).toBeLessThanOrEqual(241)
    expect(clip('短摘要', 'zh')).toBe('短摘要')
    expect(clip('x'.repeat(500), 'en').endsWith('…')).toBe(true)
  })
})

describe('ai-daily 版别（日报 / 周报）', () => {
  // 版式共用一套，只有称呼不同。**称呼错位是门禁抓不到的**：check_daily 只管
  // 「台账与页面对得上」，它不读报头印的是「日报」还是「周报」。所以这里钉一条：
  // 周报的版面上不许出现「AI 日报」，反之亦然。
  const fake = (edition: string) => ({
    edition,
    issueNo: 49,
    generatedAt: new Date().toISOString(),
    nowMs: Date.now(),
    windowHours: 168,
    windowLabel: '11/28 — 12/05',
    tzLabel: 'UTC+8',
    counts: { items: 0, sourcesOk: 29, sourcesTotal: 29, sourcesFailed: 0, crossSource: 0, filtered: 0 },
    sections: [],
    pageCount: 7,
    pageOf: new Map(),
    lead: null,
    sources: [],
  })

  test('周报用周报的称呼，日报用日报的称呼，互不串台', async () => {
    const { renderIndex } = await import('../scripts/render.mjs')
    const weekly = renderIndex(fake('weekly') as never)
    expect(weekly).toContain('AI 周报')
    expect(weekly).toContain('本周头条')
    expect(weekly).toContain('本周收录')
    expect(weekly).not.toContain('AI 日报')

    const daily = renderIndex(fake('daily') as never)
    expect(daily).toContain('AI 日报')
    expect(daily).toContain('今日头条')
    expect(daily).not.toContain('AI 周报')
  })

  test('缺 edition 的老报告按日报渲染（不因为少一个字段就崩）', async () => {
    const { renderIndex } = await import('../scripts/render.mjs')
    expect(renderIndex(fake(undefined as never) as never)).toContain('AI 日报')
  })
})

describe('ai-daily 周报（归纳层）', () => {
  test('周报门禁的反向验证：好数据放行 + 十三个凿洞逐个被抓', async () => {
    const { selftest } = await import('../scripts/check_weekly.mjs')
    const r = selftest()
    expect(r.ok, r.lines.filter((l: string) => l.startsWith('[FAIL]')).join('\n')).toBe(true)
    expect(r.lines.filter((l: string) => l.startsWith('[PASS]')).length).toBeGreaterThanOrEqual(15)
  })

  test('能从带围栏/前后缀的输出里抠出 JSON 对象', async () => {
    const { extractJsonObject } = await import('../scripts/weekly.mjs')
    expect(extractJsonObject('说明\n```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(extractJsonObject('{"a":{"b":[1,2]}}')).toEqual({ a: { b: [1, 2] } })
    expect(extractJsonObject('没有对象')).toBe(null)
  })

  test('周报打分：同一条新闻，越新分越高；被多家报道分更高', async () => {
    const { weeklyScore } = await import('../scripts/weekly.mjs')
    const now = Date.parse('2026-12-05T05:00:00Z')
    const mk = (ageH: number, also: unknown[] = []) => ({
      publishedAt: new Date(now - ageH * 3600_000).toISOString(),
      weight: 0.8, also,
    })
    expect(weeklyScore(mk(6) as never, now)).toBeGreaterThan(weeklyScore(mk(60) as never, now))
    expect(weeklyScore(mk(30, [{ url: 'x' }]) as never, now)).toBeGreaterThan(weeklyScore(mk(30) as never, now))
  })

  test('相关性回归：minimax 命中、microsoft.com/en-us/research 路径命中、泛 robotics 不再误收', async () => {
    const { isAiHost } = await import('../scripts/relevance.mjs')
    expect(relevance({ title: 'MiniMax ships new speech synthesis', summary: '' }, { focus: 'general' }).ok).toBe(true)
    expect(isAiHost('https://www.microsoft.com/en-us/research/blog/foo/')).toBe(true)
    expect(isAiHost('https://www.microsoft.com/en-us/windows/')).toBe(false)
    expect(relevance({ title: 'Factory robotics arm speeds up welding', summary: '' }, { focus: 'general' }).ok).toBe(false)
  })
})
