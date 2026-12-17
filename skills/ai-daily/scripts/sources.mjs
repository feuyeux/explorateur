// sources.mjs —— AI 日报的信源注册表（唯一事实源）
//
// **为什么是注册表而不是散落在抓取代码里的 URL**：信源是这份日报的「口径」——
// 哪些栏目、每栏几家、权重多高、失败算谁的。这些一旦散开，改一个信源要翻三个文件，
// 而且没法回答「这一期到底覆盖了谁」。
//
// **kind 三种**（解析器按 kind 分派，不做自动嗅探）：
//   rss  —— RSS 2.0 / Atom（<item> 或 <entry>）
//   json —— 结构化 API（各源一个适配器，见 fetch.mjs）
//
// **weight 是头条打分用的先验，不是「重要性」**：官方实验室与一手文档权重高，
// 聚合媒体权重低——不是因为它们不重要，而是因为同一件事先在它们那儿出现。
//
// **section 是默认栏目**，分类器会在标题/摘要关键词命中时改写（见 classify.mjs）。
// 六个栏目与 B 站《AI 大模型周报》的覆盖面一致：模型 / 论文 / 工具 / 开源 / 基建 / 政策。
//
// **focus 是相关性闸的档位**（见 relevance.mjs）：
//   'ai'      —— 这家本身就是 AI 专题（官方博客 / arXiv / TechCrunch AI / 量子位…）。
//                默认收录，只过滤明确的垃圾（路由别名、SEO 农场仓库）。
//   'general' —— 这家是泛科技媒体（雷峰网 / InfoQ / HN 首页 / MIT TR…）。
//                **必须命中 AI 词表**才收——实测 2026-12-01：雷峰网当天的头条是
//                「广州车展 / 广汽电池 3.0 / 东风日产 NX7」，HN 首页有「红发与麻醉
//                耐受基因」「逻辑谜题日历」，InfoQ 有「Rust 版本号迈入三位数」，
//                不设这道闸，四成版面会被泛科技新闻挤掉。
export const SECTIONS = [
  { id: 'model', name: '模型发布', short: '模型', desc: '前沿模型上新与版本迭代' },
  { id: 'paper', name: '论文研究', short: '论文', desc: '论文、基准与可复现研究' },
  { id: 'tool', name: '工具应用', short: '工具', desc: '产品、Agent 与开发者工具' },
  { id: 'oss', name: '开源生态', short: '开源', desc: '开放权重、仓库与社区项目' },
  { id: 'infra', name: '算力基建', short: '基建', desc: '芯片、数据中心与电力' },
  { id: 'policy', name: '政策安全', short: '政策', desc: '监管、出口管制与安全事件' },
]

export const SECTION_IDS = SECTIONS.map((s) => s.id)

export function sectionById(id) {
  return SECTIONS.find((s) => s.id === id) ?? null
}

/**
 * 信源注册表。
 *
 * `lang` 只影响分类器的中文关键词命中；`weight` 参与头条打分；
 * `focus` 决定相关性闸的档位；`notes` 记录这一家为什么在名单里——
 * 信源表本身也是一份判断，改名单时该看得到理由。
 */
export const SOURCES = [
  // ── 一手：实验室与厂商官方发布 ────────────────────────────────
  { id: 'openai-news', name: 'OpenAI News', kind: 'rss', url: 'https://openai.com/news/rss.xml', section: 'model', lang: 'en', weight: 1.0, focus: 'ai', notes: '官方发布与公告' },
  { id: 'openai-blog', name: 'OpenAI Blog', kind: 'rss', url: 'https://openai.com/blog/rss.xml', section: 'model', lang: 'en', weight: 0.9, focus: 'ai', notes: '技术博客' },
  { id: 'deepmind', name: 'Google DeepMind', kind: 'rss', url: 'https://deepmind.google/blog/rss.xml', section: 'paper', lang: 'en', weight: 1.0, focus: 'ai', notes: '研究博客' },
  { id: 'google-ai', name: 'Google AI', kind: 'rss', url: 'https://blog.google/technology/ai/rss/', section: 'model', lang: 'en', weight: 0.9, focus: 'ai', notes: 'Google AI 官方博客' },
  { id: 'google-research', name: 'Google Research', kind: 'rss', url: 'https://research.google/blog/rss/', section: 'paper', lang: 'en', weight: 0.9, focus: 'ai', notes: '研究博客' },
  { id: 'google-dev', name: 'Google Developers', kind: 'rss', url: 'https://blog.google/technology/developers/rss/', section: 'tool', lang: 'en', weight: 0.8, focus: 'general', notes: '开发者产品更新（泛科技源，非 AI 条目要过相关性闸）' },
  { id: 'aws-ml', name: 'AWS Machine Learning', kind: 'rss', url: 'https://aws.amazon.com/blogs/machine-learning/feed/', section: 'tool', lang: 'en', weight: 0.8, focus: 'ai', notes: '云侧 AI 服务' },
  { id: 'apple-ml', name: 'Apple ML', kind: 'rss', url: 'https://machinelearning.apple.com/rss.xml', section: 'model', lang: 'en', weight: 0.8, focus: 'ai', notes: '端侧模型' },
  { id: 'msr', name: 'Microsoft Research', kind: 'rss', url: 'https://www.microsoft.com/en-us/research/feed/', section: 'paper', lang: 'en', weight: 0.8, focus: 'ai', notes: '研究博客' },
  { id: 'nvidia', name: 'NVIDIA Blog', kind: 'rss', url: 'https://blogs.nvidia.com/feed/', section: 'infra', lang: 'en', weight: 0.8, focus: 'ai', notes: '芯片与算力基建' },

  // ── 论文与研究 ────────────────────────────────────────────────
  //
  // **windowHours 是「日期滞后」的补偿，不是「低频」的补丁**（两者要分清）：
  //   · arXiv 的公布有**一天延迟**——今天宣布的批次，updated 还停在昨天；
  //     且 API 的 submittedDate 排序**落后一天**（实测 2026-12-01：按 submittedDate
  //     排，最新的一条是 11-28，36 小时窗内一条不剩）。改按 lastUpdatedDate 排，
  //     再给 72 小时窗，正好抵消这个系统性偏移。
  //   · HF Daily Papers 的条目带的是**论文本身的发表日**（实测：date=2026-12-01 的
  //     列表里，论文 publishedAt 是 11-26），所以要给 168 小时窗。
  //   · 低频源（NVIDIA / Apple ML / DeepMind / SemiAnalysis）**不给宽窗**——
  //     它们是「一周更一篇」的事实，用宽窗去捞旧闻才是真的不实时。
  { id: 'arxiv-ai', name: 'arXiv cs.AI', kind: 'rss', url: 'https://export.arxiv.org/api/query?search_query=cat:cs.AI&sortBy=lastUpdatedDate&sortOrder=descending&max_results=40', section: 'paper', lang: 'en', weight: 0.7, focus: 'ai', windowHours: 72, maxItems: 12, notes: '按最近更新时间倒序（submittedDate 排序落后一天，36 小时窗内会一条不剩）；每日限取 12 条，避免一版全是 arXiv' },
  { id: 'arxiv-cl', name: 'arXiv cs.CL', kind: 'rss', url: 'https://export.arxiv.org/api/query?search_query=cat:cs.CL&sortBy=lastUpdatedDate&sortOrder=descending&max_results=40', section: 'paper', lang: 'en', weight: 0.7, focus: 'ai', windowHours: 72, maxItems: 12, notes: '计算语言学；每日限取 12 条' },
  { id: 'hf-papers', name: 'HuggingFace Daily Papers', kind: 'json', url: 'https://huggingface.co/api/daily_papers?date={DATE}', section: 'paper', lang: 'en', weight: 0.8, focus: 'ai', windowHours: 168, notes: '社区评选的每日论文；条目带论文自身发表日（滞后数日），故用 168 小时窗' },

  // ── 开源生态 ──────────────────────────────────────────────────
  { id: 'hf-blog', name: 'HuggingFace Blog', kind: 'rss', url: 'https://huggingface.co/blog/feed.xml', section: 'oss', lang: 'en', weight: 0.8, focus: 'ai', notes: '开源社区动态' },
  { id: 'hf-models', name: 'HuggingFace Trending', kind: 'json', url: 'https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=30', section: 'oss', lang: 'en', weight: 0.7, focus: 'ai', notes: '趋势模型榜' },
  { id: 'github-new', name: 'GitHub 新仓库', kind: 'json', url: 'https://api.github.com/search/repositories?q=created:>{SINCE}+stars:>{MIN_STARS}+topic:ai&sort=stars&order=desc&per_page=30', section: 'oss', lang: 'en', weight: 0.6, focus: 'general', notes: '按创建时间检索，star 阈值与时间窗运行时注入；站内 SEO 农场仓库另由垃圾标记过滤' },

  // ── 模型上架（结构化，带 created 时间戳）──────────────────────
  { id: 'openrouter', name: 'OpenRouter Models', kind: 'json', url: 'https://openrouter.ai/api/v1/models', section: 'model', lang: 'en', weight: 0.7, focus: 'ai', notes: '按 created 筛窗口内新上架模型；`~` 开头的路由别名不算新发布' },

  // ── 媒体与社区 ────────────────────────────────────────────────
  { id: 'techcrunch-ai', name: 'TechCrunch AI', kind: 'rss', url: 'https://techcrunch.com/category/artificial-intelligence/feed/', section: 'tool', lang: 'en', weight: 0.7, focus: 'ai', notes: '注意：需自定义 UA，默认 UA 会被 403' },
  { id: 'verge-ai', name: 'The Verge AI', kind: 'rss', url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', section: 'tool', lang: 'en', weight: 0.7, focus: 'ai', notes: '产品与产业' },
  { id: 'arstechnica-ai', name: 'Ars Technica AI', kind: 'rss', url: 'https://arstechnica.com/ai/feed/', section: 'policy', lang: 'en', weight: 0.7, focus: 'ai', notes: '技术与政策报道' },
  { id: 'mit-tr', name: 'MIT Tech Review', kind: 'rss', url: 'https://www.technologyreview.com/feed/', section: 'policy', lang: 'en', weight: 0.8, focus: 'general', notes: '深度与治理；该站也发生物与气候稿，非 AI 条目要过相关性闸' },
  { id: 'decoder', name: 'The Decoder', kind: 'rss', url: 'https://the-decoder.com/feed/', section: 'model', lang: 'en', weight: 0.6, focus: 'ai', notes: '德语系 AI 媒体' },
  { id: 'marktechpost', name: 'MarkTechPost', kind: 'rss', url: 'https://www.marktechpost.com/feed/', section: 'tool', lang: 'en', weight: 0.6, focus: 'ai', notes: '模型与工具实测' },
  { id: 'semianalysis', name: 'SemiAnalysis', kind: 'rss', url: 'https://semianalysis.com/feed/', section: 'infra', lang: 'en', weight: 0.7, focus: 'ai', notes: '算力与半导体深度' },
  { id: 'hn-front', name: 'Hacker News 首页', kind: 'json', url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30', section: 'tool', lang: 'en', weight: 0.6, focus: 'general', notes: '开发者社区热度；泛科技源，非 AI 条目要过相关性闸' },
  { id: 'hn-show', name: 'Show HN', kind: 'json', url: 'https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&numericFilters=created_at_i>{SINCE_UNIX}&hitsPerPage=30', section: 'oss', lang: 'en', weight: 0.6, focus: 'general', notes: '新项目发布；**按时间倒序**取（search 端点按热度排，实测最新一条是上月）；泛科技源，非 AI 条目要过相关性闸' },

  // ── 中文信源 ──────────────────────────────────────────────────
  { id: 'qbitai', name: '量子位', kind: 'rss', url: 'https://www.qbitai.com/feed', section: 'model', lang: 'zh', weight: 0.8, focus: 'ai', notes: '中文 AI 媒体' },
  { id: 'infoq-cn', name: 'InfoQ 中文', kind: 'rss', url: 'https://www.infoq.cn/feed', section: 'tool', lang: 'zh', weight: 0.7, focus: 'general', notes: '工程实践媒体，泛软件工程内容要过相关性闸；**RSS 的 description 不含正文**，只有「点击查看原文」的导流链接（实测 2026-12-01），所以这类条目天然没有摘要' },
  { id: 'leiphone', name: '雷峰网', kind: 'rss', url: 'https://www.leiphone.com/feed', section: 'infra', lang: 'zh', weight: 0.7, focus: 'general', notes: '产业与算力；泛科技媒体，汽车/消费电子稿要过相关性闸' },
]

export const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]))

/** 信源失败时的占位：失败是一等状态（null），不是「0 条」。 */
export function sourceStatus(ok, count, error) {
  return { ok, count, error: ok ? null : String(error ?? 'unknown') }
}
