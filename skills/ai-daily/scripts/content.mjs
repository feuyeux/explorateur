// content.mjs —— 「版面写的是什么」这一层的判定：资讯本身 vs 信源视角
//
// **问题（2026-12-01 人眼核验抓到）**：页面上有一批摘要是**以信源/容器自身为视角**
// 的元描述，而不是「这条新闻讲了什么」。实测样本：
//
//   · 「内容为腾讯云数据库 DBTalk 相关分享。」      —— InfoQ 的 RSS description 原句
//   · 「报道聚焦Google AI编程用户因封号与涨价问题产生的不满。」
//   · 「内容围绕单个 Claude Code 会话扩展为智能体团队。」
//   · 「Show HN 项目每月提供 100 个新鲜对抗测试，当前 1 分 0 评论。」—— 抓取元信息
//
// 这些句子描述的是「**这篇文章/这个内容/这个分享是什么**」，读者要的是
// 「**这条新闻发生了什么**」。前者是工具抓取动作的自我描述，读者看了等于没看。
//
// **两个根因**（都不是「模型不听话」这么简单）：
//   ① **素材本身就是容器句**：InfoQ 的 RSS description 就是「内容为 XXX 相关分享」。
//      模型只是忠实地压缩了它——把容器句喂进去，模型就会产出容器句。
//   ② **素材为空时模型只能硬编**：HN 首页 / Show HN 的 API 不返回正文，
//      模型在没有信息可写时编出一句「内容围绕……」，看着像摘要、实则零信息。
//
// **这一层提供三个确定性判定**（不调模型，全部可测）：
//   · metaPerspective(text) —— 这段话是不是在描述信源/容器/抓取元信息
//   · usableMaterial(raw)   —— 原始素材里有没有值得写成摘要的实质内容
//   · displaySummary(item)  —— 台账与页面**共用**的摘要选取口径（两端必须一致）
//
// **为什么判定必须是确定性的**：分栏、相关性、摘要口径这三件事都要「今天这样判，
// 明天还这样判」。交给模型判 = 版面每天的松紧不一样，读者没法建立信任。
//
// ⚠️ `degenerate()` 定义在**本文件**（原来在 curate.mjs）：它和 metaPerspective
// 是同一族判定（都在管「这段文字能不能当摘要用」），放一起才不会漂。
// curate.mjs 仍然 re-export 它，老的 import 路径不变。

/**
 * 退化摘要判定：去掉空白与标点后几乎没有实词 = 模型在**硬编**。
 *
 * **为什么要单独判**：有些信源的 RSS 里**没有正文**，只有导流链接
 * （实测 InfoQ 中文：`&lt;div align='right'&gt;&lt;a …&gt;点击查看原文&lt;/a&gt;&lt;/div&gt;`，
 * 洗完就是空串）。素材为空时模型有时会吐一个 ">" 这种符号当摘要——
 * 它既不是内容，也不是空，放进版面就是一行莫名其妙的尖括号。
 * 这种摘要**丢掉**（保留标题），并标 fallback，不让它混进页面。
 */
export function degenerate(text) {
  const s = String(text ?? '').replace(/[\s\p{P}\p{S}]/gu, '')
  return s.length < 3
}

/**
 * 容器式主语：**以「文章/内容/报道/分享」这类载体为主语**去描述内容。
 *
 * 判据口径是「主语是不是载体」：
 *   · 「内容为 XXX 相关分享」   → 主语是「内容」   → 载体视角
 *   · 「报道聚焦 XXX」           → 主语是「报道」   → 载体视角
 *   · 「OpenAI 介绍了新模型」    → 主语是「OpenAI」 → 资讯视角，放行
 *
 * 所以每条规则都**锚在句首**（载体当主语必然出现在开头），而不是「句中出现
 * 「介绍」二字就判」——后者会把「Anthropic 介绍了自己的新模型」这类正经摘要误杀。
 */
const CONTAINER_PATTERNS = [
  { id: 'content-subject', re: /^内容(?:为|是|围绕|聚焦|介绍|讲述|探讨|关于|包含|涉及|主要|讲)/ },
  { id: 'report-subject', re: /^(?:报道|报导|文章|稿件|研究)(?:聚焦|介绍|讲述|探讨|讨论|关注|涵盖|梳理|总结)/ },
  { id: 'this-text-subject', re: /^(?:本文|本篇)(?:介绍|讲述|探讨|讨论|聚焦|主要|梳理|总结)/ },
  { id: 'that-article-subject', re: /^这篇(?:文章|报道|分享|帖子|内容|研究)?(?:介绍|讲述|探讨|讨论|聚焦|主要|讲|梳理|总结)/ },
  { id: 'a-article-subject', re: /^该(?:文章|报道|文|帖子|分享|内容|研究)(?:介绍|讲述|探讨|讨论|聚焦|主要|讲|梳理|总结)/ },
  { id: 'en-container-subject', re: /^(?:this|the)\s+(?:article|post|blog\s*post|piece|paper|study)\s+(?:discusses|describes|introduces|covers|explains|presents|talks\s+about)/i },
  // 议程/栏目的自我描述：「议题为 X」「主题为 X，标题为 Y」
  // ——说的是「这场活动排了什么」，不是「行业里发生了什么」。
  //
  // ⚠️ 「议题/主题/话题/栏目」**锚在子句开头**（^）：正文里出现「主题为」不一定是
  // 议程描述（「该方案的主题为多智能体协作」是讲事实）。
  { id: 'agenda-subject', re: /^(?:议题|主题|话题|栏目)(?:为|是|叫)/ },
  // 「X 的议题是 Y」——同样是在报议程，但「议题」不在句首（实测 InfoQ：
  // 「腾讯云数据库 DBTalk 的议题是 AI 应用背后的数据库架构与工程实践。」）。
  // 只认「议题」不认「主题」：主题在正文里是常用词（「该方案的主题为…」是讲事实），
  // 议题几乎只出现在议程语境。
  { id: 'agenda-of', re: /(?:的)?议题(?:为|是|叫)/ },
]

/**
 * 只在**整句**判的规则（子句级不判）。
 *
 * 「标题为 X」在句中出现完全可能是讲事实：「Anthropic 发布新模型，标题为 Claude Opus」。
 * 只有**整句就是**在报栏目标题时才是容器视角——那正是 HuggingFace Blog 那种
 * 「主题为边缘 AI，标题为仙境中的边缘 AI」的写法（前半句已被 agenda-subject 抓住）。
 */
const WHOLE_ONLY_PATTERNS = [
  { id: 'agenda-title', re: /^(?:标题|篇名|题目)(?:为|是|叫)/ },
]

/**
 * **信源名当主语**：句子开头就是「谁发布的」，而不是「发生了什么」。
 *
 * 实测样本：「InfoQ中文呈现，内容围绕……」——前半句在讲信源，后半句在讲容器，
 * 整句零行业信息。信源名本身不是新闻：读者关心的是「OpenAI 发布了什么」，
 * 不是「OpenAI News 这个源发了什么」。
 *
 * ⚠️ **只认「信源名 + 发布/呈现/收录」这类动词**，不认「OpenAI 发布了新模型」——
 * 那是**正规新闻**（主语是公司，谓语是发布），必须放行。区别在于后者是
 * 「公司作为行为主体」，前者是「媒体作为发布者」。
 */
const SOURCE_SUBJECT = /^(?:InfoQ\s*中文|InfoQ|Show\s*HN|Hacker\s*News|量子位|雷峰网|TechCrunch|The\s*Verge|Ars\s*Technica|MIT\s*Tech\s*Review|The\s*Decoder|MarkTechPost|SemiAnalysis|arXiv|HuggingFace|OpenAI\s*News|OpenAI\s*Blog)(?:中文)?\s*(?:呈现|发布|收录|报道|推出|分享|介绍|登载|刊发|发文)/

/**
 * 抓取元信息：把「这条新闻在站点上的热度指标」写进了摘要。
 *
 * 实测样本：「……当前 1 分 0 评论」——分数与评论数是 HN 的元数据，
 * 已经归到 `meta` 单独显示（见 fetch.mjs），不该再以正文身份出现在摘要里。
 */
const META_PATTERNS = [
  { id: 'score-and-comments', re: /\d+\s*分\s*\d+\s*(?:条)?评论/ },
  { id: 'current-score', re: /当前\s*\d+\s*分/ },
  { id: 'view-count', re: /\d+\s*(?:次)?(?:浏览量|阅读量|点击量|观看量)/ },
  { id: 'rss-tail', re: /(?:相关议题|相关分享|相关报道)$/ },
]

/**
 * 判定一段文本是不是「信源视角的元描述」。
 *
 * **判的是子句，不只判整句**：实测「InfoQ中文呈现，内容围绕……。」——载体词出现在
 * 逗号之后的子句开头。只看整句开头会漏掉这种（整句以「InfoQ中文呈现」开头，
 * 看似不是载体视角，其实信息量全在第二个子句）。
 *
 * @param {string} text
 * @returns {{hit: boolean, id: string|null}} `id` 是命中的规则（可写进台账留痕）
 */
export function metaPerspective(text) {
  const s = String(text ?? '').trim()
  if (!s) return { hit: false, id: null }

  for (const p of CONTAINER_PATTERNS) {
    if (p.re.test(s)) return { hit: true, id: p.id }
  }
  for (const p of WHOLE_ONLY_PATTERNS) {
    if (p.re.test(s)) return { hit: true, id: p.id }
  }
  if (SOURCE_SUBJECT.test(s)) return { hit: true, id: 'source-subject' }
  for (const p of META_PATTERNS) {
    if (p.re.test(s)) return { hit: true, id: p.id }
  }

  // 子句级：逗号 / 分号切开后，每段的开头单独判一次载体主语。
  for (const clause of s.split(/[，,；;]/)) {
    const c = clause.trim()
    if (!c) continue
    for (const p of CONTAINER_PATTERNS) {
      if (p.re.test(c)) return { hit: true, id: p.id }
    }
    if (SOURCE_SUBJECT.test(c)) return { hit: true, id: 'source-subject' }
  }
  return { hit: false, id: null }
}

/**
 * 原始素材能不能写成摘要。
 *
 * **为什么素材要单独判**：InfoQ 的 description 原句就是「内容为 XXX 相关分享」——
 * 这是**信源给抓取器的容器句**，不是正文。把它当素材喂给模型，模型会照抄容器框架
 * （实测产出「内容围绕单个 Claude Code 会话扩展为智能体团队」这种零信息摘要）。
 *
 * @param {string} raw 抓回来的原始 description
 * @returns {{ok: boolean, reason: string|null}} reason 为 'empty' 或命中的规则 id
 */
export function usableMaterial(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return { ok: false, reason: 'empty' }
  if (degenerate(s)) return { ok: false, reason: 'empty' }
  const m = metaPerspective(s)
  if (m.hit) return { ok: false, reason: m.id }
  return { ok: true, reason: null }
}

/**
 * **台账与页面共用的**摘要选取口径。
 *
 * 三条规则，顺序承重：
 *   1. 优先用改写后的中文摘要（`summaryZh`）——但它自己也不能是信源视角；
 *   2. 退回原始素材（`summary`）——同样要过信源视角判定；
 *   3. 两条都不合格 → **返回空串**（版面上不显示摘要段）。
 *
 * **为什么不能「总能兜到一句」**：兜底的正确姿势是**留白**，不是拿容器句凑数。
 * 详情页里一条没有摘要的条目，读起来是「这条我们只有标题」，这是事实；
 * 而「内容为 XXX 相关分享」读起来是「这条我们说了句废话」，那是噪声。
 *
 * ⚠️ 台账（items.json）与页面（HTML）必须调**同一个函数**——台账说一套、页面显示
 * 另一套，下游加工就对不上（这也是 build_daily.mjs 与 render.mjs 的硬约定）。
 *
 * @param {{summaryZh?: string|null, summary?: string|null}} item
 * @returns {string} 可直接展示的摘要（可能为空串）
 */
export function displaySummary(item) {
  const zh = String(item?.summaryZh ?? '').trim()
  if (zh && !metaPerspective(zh).hit && !degenerate(zh)) return zh
  const raw = String(item?.summary ?? '').trim()
  if (raw && !metaPerspective(raw).hit && !degenerate(raw)) return raw
  return ''
}
