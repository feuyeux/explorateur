// relevance.mjs —— 相关性闸：这一条是不是「AI 日报该收的东西」
//
// **为什么需要这一层**：抓回来的东西是「互联网今天更新了什么」，不是「AI 今天更新了什么」。
// 2026-12-01 实测（36 小时窗口、29 家信源、取回 155 条）里，肉眼核验抓到：
//   · 雷峰网的「广州车展 / 广汽电池 3.0 / 东风日产 NX7」共 8 条进了「模型发布」版
//   · Hacker News 首页的「红发与麻醉耐受基因」「键盘与电话数字顺序」「逻辑谜题日历」
//   · InfoQ 的「Rust 版本号迈入三位数」「.NET MAUI 默认改用 CoreCLR」
// 也就是说，**四成的版面是跟 AI 无关的新闻**——日报的版面被泛科技新闻挤掉了。
//
// **两档判定**（信源在 sources.mjs 里标 focus）：
//   focus='ai'      —— 这家本身就是 AI 专题（官方博客 / arXiv / TechCrunch AI / 量子位…）
//                      默认收录，只过滤**明确的垃圾**（路由别名、SEO 农场仓库）。
//   focus='general' —— 这家是泛科技媒体（雷峰网 / InfoQ / HN 首页 / MIT TR…）
//                      **必须命中 AI 词表**才收，否则算「跟 AI 无关」过滤掉。
//
// **过滤掉的条目要留痕**：过滤数进台账、印在信源台账旁。
// 静默丢弃 = 读者以为「今天没有这类新闻」，实际是「我们判定它不相关」——两回事。
//
// **判定口径是确定性关键词**（跟分栏一样）：同一条今天判相关，明天还得判相关。
// 模型不参与这一层——相关与否是「是不是这条新闻」，不是「怎么写这条新闻」。

/**
 * AI 词表。命中任一即视为「与 AI 相关」。
 *
 * 刻意**不放**的词：crypto / privacy / security / robotics / cloud / automation
 * —— 它们各自都有大量非 AI 的用法（币圈、安全新闻、工业机器人、天气），
 * 放进 AI 词表会把泛科技新闻全放进来（实测 'cryptography' 会把
 * 「Post-quantum cryptography is still safe」这条非 AI 新闻收进来）。
 */
export const AI_TERMS = [
  // 英文：机构与产品（全小写，无重复）
  'ai', 'a.i.', 'artificial intelligence', 'openai', 'anthropic', 'deepmind',
  'hugging face', 'huggingface', 'mistral', 'perplexity', 'cohere', 'xai',
  'gpt', 'chatgpt', 'claude', 'gemini', 'qwen', 'llama', 'deepseek', 'grok',
  'ministral', 'kimi', 'gemma', 'copilot', 'cursor', 'midjourney', 'sora',
  'stable diffusion', 'nemotron', 'mixtral', 'gpt-oss', 'minimax',
  // 英文：技术与概念
  'llm', 'large language model', 'language model', 'foundation model',
  'machine learning', 'deep learning', 'neural network', 'transformer',
  'diffusion model', 'reinforcement learning', 'fine-tune', 'fine-tuning',
  'fine-tuned', 'inference', 'training run', 'pretraining', 'pre-training',
  'context window', 'token', 'tokens', 'embedding', 'embeddings', 'prompt',
  'prompts', 'prompting', 'agentic', 'ai agent', 'ai agents', 'agent', 'agents', 'chatbot',
  'reasoning model', 'benchmark', 'benchmarks', 'dataset', 'sota',
  'multimodal', 'text-to-image', 'text-to-video', 'generative',
  'open weights', 'open-weight', 'weights released', 'ai model',
  'ai models', 'ai tool', 'ai tools', 'ai platform', 'ai chip', 'ai chips',
  'ai sdk', 'ai startup', 'ai lab', 'ai labs',
  'ai safety', 'ai regulation', 'ai research', 'ai coding',
  'mcp', 'model context protocol', 'rag', 'retrieval-augmented',
  'world model', 'autonomous driving', 'self-driving',
  'nvidia', 'h100', 'h200', 'blackwell', 'tpu', 'gpu cluster', 'ai infra',
  'superintelligence', 'agi', 'alignment', 'red team', 'ai detection',
  'ai slop', 'ai generated', 'ai-generated', 'ai security',
  'ai policy', 'ai company', 'ai product', 'ai features', 'ai assistant',
  'ai coding assistant', 'ai act', 'ai bill',
  // 中文
  '人工智能', '大模型', '大语言模型', '生成式', '生成式ai', '智能体',
  '多模态', '机器学习', '深度学习', '神经网络', '大模型推理', '推理模型',
  '提示词', '预训练', '微调', '智能助手', 'ai助手', '算法模型', '模型训练',
  '算力', '智算', '智能算力', '推理芯片', 'ai芯片', 'ai算力', '国产模型',
  '开源模型', '权重', '基准', '论文', '预印本', '具身智能', '自动驾驶',
  '无人驾驶', '机器人', 'ai编程', 'ai代码', '智能体应用',
  '超人工智能', '深度求索', '文心', '通义', '千问', '豆包', '智谱',
  '月之暗面', '阶跃星辰', '谷歌deepmind',
]

/**
 * 中文「模型家族」复合词正则。
 *
 * **为什么单列**：「模型」单独作为词表条目会把「经济模型 / 气象模型 / 3D 模型」
 * 全放进来（实测「模型」会额外收 3 条，其中「字节语音合成模型」「阶跃旗舰模型」
 * 是该收的，但泛化到所有中文语境就不可控）。收紧成**带 AI 修饰语的复合词**，
 * 命中面小且方向明确。
 */
const MODEL_COMPOUND = [
  // 模型 + 训练/学习/推理/参数/评测/对齐/幻觉/偏见/微调/部署/服务/架构/权重/学会…
  /模型(?:训练|学习|推理|参数|评测|对齐|幻觉|偏见|微调|部署|服务|架构|权重|评估|能力|效果|学会|学到|行为)/,
  // 模型 + 会/能/将/正在 + 学（模型学会了用户意图 / 模型能否推理）
  /模型(?:会|能|将|正在|是否)[^，。]{0,4}学/,
  // 训练/推理/学习/评测/视觉/语言/多模态/基础/生成式/领域/语音/大/小/智能/旗舰 + 模型
  /(?:训练|推理|学习|评测|视觉|语言|多模态|基础|生成式|领域|语音|大|小|智能|旗舰)模型/,
  // 语音合成模型 / 图像生成模型（合成/生成 + 模型）
  /(?:语音合成|图像生成|文字生成|视频生成)模型/,
  // 模型 + 架构/家族/系列（旗舰模型 / 基座模型）
  /模型(?:家族|系列|架构|参数规模)/,
]

/**
 * **URL 主机名**判据：官方 AI 厂商域名下的内容一律相关。
 *
 * **为什么需要**：HN 首页这类泛源会用**极简标题**转述官方公告——
 * 实测「People must remain in control of the future」（OpenAI 官方博文）
 * 标题里**一个 AI 词都没有**，但它就挂在 `openai.com` 下，是一手 AI 发布。
 * 纯靠词表会把它过滤掉（词表只认文字，不认出处）。
 *
 * **口径**：只认**明确的 AI 厂商官方域名**，不认「.ai」这类后缀（后缀太泛，
 * 任何公司的 .ai 站点都可能被误判）。
 */
const AI_HOSTS = [
  'openai.com',
  'anthropic.com',
  'darioamodei.com',       // Anthropic CEO 个人站（实测其长文标题里一个 AI 词都没有）
  'deepmind.google',
  'huggingface.co',
  'mistral.ai',
  'perplexity.ai',
  'ai.meta.com',
  'research.google',
  'microsoft.com/en-us/research',
  'nvidia.com',
  'ai.google.dev',
]

/** URL 主机名（及可选路径前缀）是否属于官方 AI 厂商。 */
export function isAiHost(url) {
  let u
  try { u = new URL(String(url ?? '')) } catch { return false }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const path = u.pathname.toLowerCase()
  return AI_HOSTS.some((h) => {
    const slash = h.indexOf('/')
    if (slash < 0) return host === h || host.endsWith('.' + h)
    const hHost = h.slice(0, slash)
    const hPath = h.slice(slash)
    return (host === hHost || host.endsWith('.' + hHost)) && (path === hPath || path.startsWith(hPath + '/'))
  })
}

/**
 * 垃圾标记：命中即判「不是新闻」或「不是新东西」，**与 focus 无关**。
 *
 * ① `alias` —— OpenRouter 的**路由别名**，不是新模型。
 *    实测：`~google/gemini-hydrogen-latest` 的 description 是
 *    「This model always redirects to the latest model in the Gemini family」，
 *    它不发布任何新东西，只是把请求转到别处。`~` 前缀就是别名标记。
 * ② `seo-farm` —— GitHub 上的 SEO 农场仓库。
 *    实测：`chunkbuffer/gemma-3-local-ai-win64` 的 description 是
 *    「Gemma 3, Gemma 3 Download Free Windows x64, Gemma 3 Pro Portable Setup
 *    Studio Edition, Gemma 3 Local AI」——关键词堆砌模板，站内批量生成的导流页。
 */
const JUNK_PATTERNS = [
  { id: 'alias', test: (t) => /^~/.test(t) },
  { id: 'seo-farm', test: (t) => /download free|portable setup|setup studio edition|free download|windows x64 download/i.test(t) },
  { id: 'keyword-stuff', test: (t) => countCommas(t) >= 6 && !/[.!?。！？]/.test(t) },
]

function countCommas(t) {
  return (String(t).match(/,/g) ?? []).length
}

/**
 * 词表命中判定：**ASCII 词按词边界，中文词按子串**。
 *
 * **为什么不能一律用 includes**（2026-12-01 人眼核验抓到的真漏网）：
 * 词表里有 `ai`，而「n**ai**onwide」里就含 "ai"——于是
 * 「Cause of FAA systems failure that grounded flights nationwide identified」
 * （全美航班停飞的系统故障，**与 AI 毫无关系**）被判成 AI 相关，收进了工具应用版。
 *
 * 这跟分栏层早就踩过的坑是同一个：**英文关键词必须按词边界匹配**
 * （classify.mjs 的 compileWord：「act」命中 fact/transaction 把游戏新闻判成政策）。
 * 词表层的子串匹配只是把同一类错误搬到了另一个地方。
 *
 * **判定口径**：
 *   · **单个 ASCII 词** → **词元前缀**匹配（token 以该词开头即算命中）：
 *     `ai` 命中 `AI` / `AI4S` / `ai-powered`（切词后是独立 token），
 *     **不命中** `nationwide` / `said` / `email` / `detail`（词元不以 "ai" 开头）。
 *     词元以该词开头且后面紧跟数字或 s（`ai4s` / `agents`）也算命中。
 *   · **含空格/点/连字符的 ASCII 词**（`artificial intelligence` / `a.i.` / `gpt-oss`）
 *     → 两端词边界匹配，尾部允许复数 s（`world models`）。
 *   · **中文词** → 仍按子串（中文没有词边界可用，且词表里的中文词都足够长）。
 *
 * @param {string} blob 标题 + 摘要
 * @param {string} term 词表条目
 */
export function matchTerm(blob, term) {
  const text = String(blob)
  // 中文（及其他非 ASCII）走子串：中文没有词边界可用，
  // 且词表里的中文词都足够长（「具身智能」「预训练」「智能算力」），子串命中不会误伤。
  if (/[^\x00-\x7f]/.test(term)) return text.toLowerCase().includes(term) ? term : null

  // 多词 / 带点 / 带连字符：两端词边界 + 可选复数
  // （`artificial intelligence` / `a.i.` / `gpt-oss` / `world models`）
  if (/[ .\-]/.test(term)) {
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`(?<![a-z0-9])${esc}s?(?![a-z0-9])`, 'i')
    return re.test(text) ? term : null
  }

  // 单个 ASCII 词：**词元前缀**匹配。
  //   命中：AI / AI4S / ai-powered（切词后是独立 token，或以该词开头）
  //   不命中：nationwide / said / email / detail（词元不以该词开头）
  // 词元以该词开头且后面紧跟数字（ai4s）或复数 s（agents）→ 仍算命中。
  const tokens = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  for (const tok of tokens) {
    if (tok === term) return term
    if (tok.startsWith(term)) {
      const rest = tok.slice(term.length)
      if (rest === 's' || /^\d/.test(rest)) return term
    }
  }
  return null
}

/**
 * 判定一条是否收录。
 *
 * @param {{title: string, summary?: string, url?: string}} item
 * @param {{focus?: 'ai'|'general'}} source
 * @returns {{ok: boolean, reason: string|null, term: string|null}}
 *   `reason` 为 null 表示收录；否则是过滤原因（alias / seo-farm / keyword-stuff / not-ai）。
 */
export function relevance(item, source = {}) {
  const title = String(item.title ?? '')
  const summary = String(item.summary ?? '')
  const blob = `${title} ${summary}`

  // 垃圾标记先判——垃圾不管是不是 AI 都不收。
  for (const j of JUNK_PATTERNS) {
    if (j.test(blob)) return { ok: false, reason: j.id, term: null }
  }

  const focus = source.focus ?? 'ai'
  if (focus === 'ai') return { ok: true, reason: null, term: null }

  // 泛源：必须命中 AI 词表（或模型复合词 / 官方 AI 域名）。
  //
  // **顺序有讲究**：先查词表（最具体），再查复合词，最后查域名（最宽）。
  // 命中词要写进台账的 `term` 字段，读者才知道「凭什么收它」。
  for (const term of AI_TERMS) {
    if (matchTerm(blob, term)) return { ok: true, reason: null, term }
  }
  for (const re of MODEL_COMPOUND) {
    if (re.test(blob)) return { ok: true, reason: null, term: '模型复合词' }
  }
  // 官方 AI 厂商域名：标题再简略也收（实测 OpenAI 官方博文标题里一个 AI 词都没有）
  if (isAiHost(item.url)) return { ok: true, reason: null, term: '官方AI域名' }
  return { ok: false, reason: 'not-ai', term: null }
}

/** 批量判定，返回 { kept, filtered }。filtered 每条带原因，便于台账留痕。 */
export function filterRelevant(items, sourceById) {
  const kept = []
  const filtered = []
  for (const item of items) {
    const src = sourceById.get(item.sourceId) ?? {}
    const r = relevance(item, src)
    if (r.ok) {
      kept.push(item)
    } else {
      filtered.push({
        id: item.id,
        title: item.title,
        url: item.url,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        reason: r.reason,
      })
    }
  }
  return { kept, filtered }
}

/** 过滤原因的中文说明（渲染层用）。 */
export const REASON_LABELS = {
  'not-ai': '与 AI 无关',
  alias: '路由别名（非新发布）',
  'seo-farm': 'SEO 农场仓库',
  'keyword-stuff': '关键词堆砌',
}
