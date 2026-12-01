// metaPerspective.test.ts —— 「摘要是不是资讯本身」的判定单测
//
// 这组用例的价值全在**两头**：
//   · 正样本（bad）必须全被抓 —— 否则容器句照旧贴进版面；
//   · 反样本（good）必须全放行 —— 否则把正经摘要判死，门禁变红、产线停摆。
//
// **样本全部来自真实产物**（2026-12-01 那一期 items.json + 门禁凿洞），
// 不是编的——编的样本只能证明「规则符合我的想象」。
import { describe, expect, test } from 'vitest'

import { metaPerspective, usableMaterial, displaySummary, degenerate } from '../scripts/content.mjs'

describe('信源视角判定：坏样本必须被抓', () => {
  const bad = [
    ['内容为腾讯云数据库 DBTalk 相关分享。', 'content-subject'],
    ['内容为 AICon 北京相关议题分享。', 'content-subject'],
    ['内容围绕单个 Claude Code 会话扩展为智能体团队。', 'content-subject'],
    ['报道聚焦Google AI编程用户因封号与涨价问题产生的不满。', 'report-subject'],
    ['本文介绍 Anthropic 的最新模型。', 'this-text-subject'],
    ['该文章介绍了一种新的对抗测试方法。', 'a-article-subject'],
    ['这篇分享梳理了大模型评测的三个维度。', 'that-article-subject'],
    ['Show HN 项目每月提供 100 个新鲜对抗测试，当前 1 分 0 评论。', 'score-and-comments'],
    ['腾讯云数据库 DBTalk 的议题是 AI 应用背后的数据库架构与工程实践。', 'agenda-of'],
    ['议题为智能体系统的风险归因与防御。', 'agenda-subject'],
    ['主题为边缘 AI，标题为仙境中的边缘 AI。', 'agenda-subject'],
  ]
  for (const [text, id] of bad) {
    test(`抓到：${text.slice(0, 24)}`, () => {
      const r = metaPerspective(text)
      expect(r.hit, `「${text}」应被判成信源视角`).toBe(true)
      expect(r.id).toBe(id)
    })
  }

  test('子句里的载体主语也抓到（整句以信源名开头时）', () => {
    // 实测形态：整句看着不像容器句，信息量全在逗号后的第二个子句。
    const r = metaPerspective('InfoQ中文呈现，内容围绕大模型评测展开。')
    expect(r.hit).toBe(true)
  })

  test('信源名当主语 → 抓到（媒体是发布者，不是行为主体）', () => {
    expect(metaPerspective('InfoQ中文呈现了相关内容。').hit).toBe(true)
    expect(metaPerspective('量子位报道了该模型的发布。').hit).toBe(true)
  })

  test('公司作为行为主体 → 放行（那是正规新闻）', () => {
    // 「OpenAI 发布了新模型」主语是公司、谓语是发布 = 新闻本身；
    // 「OpenAI News 发布了…」主语是媒体 = 抓取动作。
    expect(metaPerspective('OpenAI 发布了新推理模型，上下文扩展到 100 万。').hit).toBe(false)
  })
})

describe('信源视角判定：正经摘要必须放行', () => {
  const good = [
    'OpenAI 介绍了新一代推理模型，重点提升长上下文表现。',
    'Anthropic 发布 Claude 新版，聚焦编码任务的稳定性。',
    '论文讨论了稀疏注意力在小模型上的效果。',
    'Anthropic 工程师 Steve Weis 在 X 发布"Cryptography Incident Review Group"并链接网站，网站列出 Stanford、MIT、IBM Research 等密码学家。',
    'OpenAI 呼应 Anthropic 放缓 AI 呼吁',
    'Shopify创始人认为，不应再给老系统打补丁，AI将在一年内重写全球线上软件。',
    'AI代理可编辑文档、表格和演示文稿并留下评论。',
    '相关提取模型以开放权重形式提供。',
    '7.7万星开源AI编程工具被指偷数据，创始人当场破防称今晚闭源。',
    // 「标题为」不锚句首时不判：正经摘要可以在句中提到标题。
    'Anthropic 发布新模型，标题为 Claude Opus，正文讨论了长上下文表现。',
  ]
  for (const text of good) {
    test(`放行：${text.slice(0, 22)}`, () => {
      expect(metaPerspective(text).hit, `「${text}」不该被判成信源视角`).toBe(false)
    })
  }
})

describe('素材可用性：容器句不算正文', () => {
  test('信源自带的容器句 → 不可用', () => {
    expect(usableMaterial('内容为 AICon 北京相关议题分享。').ok).toBe(false)
    expect(usableMaterial('内容为 AICon 北京相关议题分享。').reason).toBe('content-subject')
  })

  test('空素材 / 退化素材 → 不可用', () => {
    expect(usableMaterial('').ok).toBe(false)
    expect(usableMaterial('   ').ok).toBe(false)
    expect(usableMaterial('>').ok).toBe(false)
  })

  test('真正文 → 可用', () => {
    expect(usableMaterial('OpenAI 发布 GPT-6.2，上下文扩展到 100 万。').ok).toBe(true)
  })
})

describe('展示口径：台账与页面共用的摘要选取', () => {
  test('优先用改写后的中文摘要', () => {
    expect(displaySummary({ summaryZh: 'OpenAI 发布 GPT-6.2。', summary: 'OpenAI ships GPT-6.2' })).toBe('OpenAI 发布 GPT-6.2。')
  })

  test('改写摘要不合格时退回原始素材', () => {
    expect(displaySummary({ summaryZh: '内容围绕 X 展开。', summary: 'OpenAI ships GPT-6.2' })).toBe('OpenAI ships GPT-6.2')
  })

  test('两条都不合格 → 留白（不拿容器句凑数）', () => {
    expect(displaySummary({ summaryZh: '内容围绕 X 展开。', summary: '内容为 Y 相关分享。' })).toBe('')
    expect(displaySummary({ summaryZh: null, summary: '' })).toBe('')
    expect(displaySummary({})).toBe('')
  })
})

describe('退化摘要判定（从 curate.mjs 搬到 content.mjs，行为不变）', () => {
  test('符号 / 空串是退化产物', () => {
    expect(degenerate('>')).toBe(true)
    expect(degenerate('  >  ')).toBe(true)
    expect(degenerate('')).toBe(true)
    expect(degenerate('……')).toBe(true)
  })

  test('正常摘要是有效内容', () => {
    expect(degenerate('已完成迁移。')).toBe(false)
    expect(degenerate('腾讯云数据库 DBTalk 聚焦 AI 应用架构')).toBe(false)
  })
})
