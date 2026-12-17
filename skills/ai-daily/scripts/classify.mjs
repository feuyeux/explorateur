// classify.mjs —— 去重、聚类、分栏、打分
//
// 这一层做四件事，顺序不能换：
//   1. **分栏**：标题+摘要的关键词命中 → 六个栏目之一（模型/论文/工具/开源/基建/政策）
//   2. **跨源聚类**：同一件事被多家报道 → 合成一条，记下「几家同时报」（这本身是重要性信号）
//   3. **去重**：同一信源内的重复链接、跨源的转载 → 只留一条，其余进 `also`
//   4. **打分**：头条候选排序（跨源覆盖数 × 信源先验权重 × 时效）
//
// **为什么关键词分栏而不是全交给模型**：分栏要**稳定**——同一句话今天归「模型」
// 明天还得归「模型」。模型每次调用都可能飘，关键词规则是确定性的。
// 模型留给「改写成中文标题 + 一句话摘要」这种**措辞**层的事（见 curate.mjs）。
import { SECTIONS, SECTION_IDS } from './sources.mjs'

/**
 * 分栏关键词表。命中即加分，取分最高者；同分回落到信源默认栏目。
 * 关键词刻意选**区分度高**的词：泛词（news / update / AI）不入选——
 * 它们会把所有条目拉进同一栏，分栏就没意义了。
 */
const SECTION_RULES = {
  model: [
    'gpt-', 'gpt5', 'gpt6', 'gemini', 'claude', 'qwen', 'llama', 'deepseek', 'glm-',
    'kimi', 'minimax', 'grok', 'mistral', 'mixtral', 'ernie', 'hunyuan', 'step-',
    'sonnet', 'opus', 'haiku', 'nemotron', 'gemma', 'phi-', 'gpt', '大模型', '模型',
    'release', 'released', 'launch', 'launches', 'launched', 'unveil', 'introduc',
    'preview', 'checkpoint', 'open weights', 'open-weight', 'context window',
    '发布', '上线', '推出', '权重', '上下文',
  ],
  paper: [
    'arxiv', 'paper', 'papers', 'preprint', 'benchmark',
    'evaluation', 'sota', 'state-of-the-art', 'dataset', 'leaderboard', 'reproduc',
    'llm-as-a-judge', 'we prove', 'theorem', 'proof', '论文', '评测', '基准',
    '数据集',
  ],
  tool: [
    'tool', 'tools', 'app', 'apps', 'assistant', 'agent', 'agents', 'agentic', 'sdk',
    'api', 'plugin', 'extension', 'copilot', 'workflow', 'automation', 'product',
    'launches', 'releases', 'chatbot', 'coding agent', 'ide', 'mcp', 'a2a',
    '工具', '应用', '助手', '智能体', '插件', '上线', '工作流', '平台',
  ],
  oss: [
    'open source', 'open-source', 'opensource', 'github', 'hugging face', 'huggingface',
    'repo', 'repository', 'star', 'fork', 'mit license', 'apache-2', 'apache 2',
    'weights released', 'model zoo', 'community', '开源', '仓库', '社区', '权重',
  ],
  infra: [
    'gpu', 'gpus', 'tpu', 'chip', 'chips', 'semiconductor', 'silicon', 'wafer', 'hbm',
    'nvidia', 'amd', 'data center', 'datacenter', 'data centre', 'cloud', 'cluster',
    'compute', 'inference cost', 'energy', 'power', 'grid', 'cooling', 'electricity',
    'capex', '算力', '芯片', '数据中心', '基建', '电力', '智算', '集群',
  ],
  policy: [
    'regulat', 'policy', 'law', 'lawsuit', 'court', 'antitrust', 'ban', 'banned',
    'export control', 'sanction', 'compliance', 'safety', 'security', 'privacy',
    'copyright', 'act', 'bill', 'senate', 'congress', 'eu ', '监管', '政策', '安全',
    '合规', '出口管制', '诉讼', '法案', '隐私', '版权',
  ],
}

/**
 * 英文关键词按**词边界**匹配，中文关键词按子串匹配。
 *
 * **为什么不能用 includes**：纯子串匹配下 'act' 会命中 fact / exact / interaction /
 * transaction，'api' 会命中 capital / rapid，'star' 会命中 startup / started——
 * 分栏会被这些偶然命中带跑（实测 2026-12-01：「Steam Next Fest 因 AI 垃圾取消」
 * 里的 'fact' 之类子串把一条游戏新闻判成「政策安全」）。
 *
 * 边界规则：词首不能紧跟字母数字，词尾同理——**但词尾是非字母数字时不限**
 * （'gpt-' 要能命中 'gpt-4'，'eu ' 要能命中 'eu ai act'）。
 */
function compileWord(w) {
  if (/[^\x00-\x7f]/.test(w)) return null // 中文：走 includes
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const tail = /[a-z0-9]$/i.test(w) ? '(?![a-z0-9])' : ''
  return new RegExp(`(?<![a-z0-9])${esc}${tail}`, 'i')
}

const COMPILED_RULES = Object.fromEntries(
  Object.entries(SECTION_RULES).map(([sec, words]) => [
    sec,
    words.map((w) => {
      const re = compileWord(w)
      return re ? { re } : { sub: w }
    }),
  ]),
)

/**
 * 分栏。返回栏目 id。
 *
 * **改动判据要命中 ≥2 个词才改栏**，否则回落到信源默认栏。
 * 理由：只命中一个泛词就改栏，等于把一条「AI 前沿研究又盯上了游戏」判进「论文研究」
 * （实测 2026-12-01，量子位那条游戏产业报道就靠一个「研究」进了论文版）。
 * 泛词已经删掉了（paper 词表不再收「研究」「实验」），但「≥2 分」是第二道保险：
 * 单一弱信号不足以改写整条新闻的归属。
 *
 * @param {string} title
 * @param {string} summary
 * @param {string} fallback 信源默认栏目
 */
export const MIN_SECTION_HITS = 2

export function classify(title, summary, fallback = 'tool') {
  const text = `${title} ${summary}`
  const scores = {}
  for (const [sec, words] of Object.entries(COMPILED_RULES)) {
    let n = 0
    for (const w of words) {
      if (w.re ? w.re.test(text) : text.toLowerCase().includes(w.sub)) n += 1
    }
    scores[sec] = n
  }
  let best = fallback
  let bestScore = 0
  for (const sec of SECTION_IDS) {
    if ((scores[sec] ?? 0) > bestScore) {
      best = sec
      bestScore = scores[sec]
    }
  }
  return bestScore < MIN_SECTION_HITS ? fallback : best
}

/** 标题归一化：用于跨源判重（小写、去标点、去停用词、压空格）。 */
export function normalizeTitle(t) {
  return String(t)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9一-鿿\s]/g, ' ')
    .replace(/\b(the|a|an|is|are|to|of|for|in|on|with|and|its|it|new|now|we|how|why|what)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 词集合（用于 Jaccard 相似度）。 */
function tokens(t) {
  return new Set(normalizeTitle(t).split(' ').filter((w) => w.length > 1))
}

/** Jaccard 相似度。 */
export function jaccard(a, b) {
  const A = tokens(a)
  const B = tokens(b)
  if (!A.size || !B.size) return 0
  let inter = 0
  for (const w of A) if (B.has(w)) inter += 1
  return inter / (A.size + B.size - inter)
}

/**
 * 跨源聚类 + 去重。
 *
 * 判据：标题 Jaccard ≥ 0.62 视为同一件事（阈值写死在这里，量之前定的）。
 * 聚类后取**信源权重最高**的条目为主条，其余进 `also`（列表里保留来源与链接，
 * 让读者看见「这事有几家同时在报」）。
 *
 * **同 URL 的条目必须先并掉**：同一条文章被三家信源转载时，标题可能一字不差
 * （标题相同 ⇒ Jaccard = 1 ⇒ 会并），但也可能措辞不同（"Anthropic delays model"
 * vs "Anthropic pushes back model launch date" ⇒ Jaccard 低于阈值 ⇒ 不并）。
 * 不并的后果是**同一条新闻在两个版各出现一次**——读者点进去看到的是同一篇，
 * 而门禁的「条目不重」判据会当场变红（实测 2026-12-01：OpenAI 同一篇
 * "People must remain in control of the future" 被 HN / News / Blog 三家收录）。
 *
 * @returns {{clusters: Array, dropped: number}}
 */
export function clusterItems(items, { threshold = 0.62 } = {}) {
  // ── 第 1 步：同 URL 强制合并（链接是硬标识，比标题可靠）──
  const byUrl = new Map()
  for (const item of items) {
    // 缺 url 的条目（理论上不该有——normalize() 已判死）退回按 id 分桶，
    // 不能因为 key 是 undefined 就把无关条目全并成一条。
    const key = item.url ?? `id:${item.id}`
    const prev = byUrl.get(key)
    if (!prev) byUrl.set(key, [item])
    else prev.push(item)
  }

  const clusters = []
  for (const group of byUrl.values()) {
    // 组内先按标题相似度再分一次（同一 URL 但标题不同的情况）
    let placed = false
    for (const c of clusters) {
      if (group.some((it) => jaccard(c.lead.title, it.title) >= threshold)) {
        c.members.push(...group)
        placed = true
        break
      }
    }
    if (!placed) clusters.push({ lead: group[0], members: [...group] })
  }

  // ── 第 2 步：跨 URL 聚类（同一件事、不同链接）──
  const merged = []
  for (const c of clusters) {
    let placed = false
    for (const m of merged) {
      if (c.members.some((it) => jaccard(m.lead.title, it.title) >= threshold)) {
        m.members.push(...c.members)
        placed = true
        break
      }
    }
    if (!placed) merged.push({ lead: c.lead, members: c.members })
  }

  const out = []
  let dropped = 0
  for (const c of merged) {
    // 主条 = 权重最高，其次发布时间最新
    const sorted = [...c.members].sort((a, b) =>
      (b.weight - a.weight) || (Date.parse(b.publishedAt ?? 0) - Date.parse(a.publishedAt ?? 0)))
    const lead = sorted[0]
    const also = sorted.slice(1).map((m) => ({
      sourceId: m.sourceId,
      sourceName: m.sourceName,
      url: m.url,
      title: m.title,
    }))
    if (also.length) dropped += also.length
    out.push({ ...lead, also })
  }
  return { clusters: out, dropped }
}

/**
 * 重要性打分（头条候选排序用）。
 *
 * 三个因子，全部可解释：
 *   - 跨源覆盖数：几家同时报 = 更可能是「大新闻」
 *   - 信源先验权重：官方/一手 > 聚合媒体
 *   - 时效：越新越高（小时级衰减）
 *
 * **不给「词数」「标题长度」加分**：那类特征跟重要性无关，只会奖励标题党。
 */
export function scoreCluster(cluster, { now = Date.now(), maxAgeHours = 36 } = {}) {
  const coverage = 1 + (cluster.also?.length ?? 0)
  const weight = cluster.weight ?? 0.5
  const ageH = cluster.publishedAt
    ? Math.max(0, (now - Date.parse(cluster.publishedAt)) / 3600_000)
    : maxAgeHours
  const freshness = 1 / (1 + ageH / 12)
  return coverage * weight * freshness
}

/** 按栏目分组（保持 SECTIONS 的固定顺序，空栏目也要出现——空就是空，不编）。 */
export function groupBySection(clusters) {
  const map = new Map(SECTION_IDS.map((id) => [id, []]))
  for (const c of clusters) {
    const sec = map.has(c.section) ? c.section : 'tool'
    map.get(sec).push(c)
  }
  for (const list of map.values()) {
    list.sort((a, b) => scoreCluster(b) - scoreCluster(a))
  }
  return map
}

export { SECTIONS, SECTION_IDS }
