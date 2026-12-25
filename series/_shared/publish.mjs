// series/_shared/publish.mjs — 三平台 H2 发布词 → manifest.json 统一构建。
// 直接消费 @feuille/core manifest.parseH2Copy + buildManifest，消除各系列 50 行 H2 胶水。
import { join } from 'node:path'

import { manifest } from '../../packages/core/src/index.ts'

export function buildSeriesManifest({ publishDir, lang, locale, slug }) {
  const xhsRec = manifest.parseH2Copy(join(publishDir, 'xiaohongshu.md'), { order: 1, lang, locale })
  const dyRec = manifest.parseH2Copy(join(publishDir, 'douyin.md'), { order: 1, lang, locale })
  const biliRec = manifest.parseH2Copy(join(publishDir, 'bilibili.md'), { order: 1, lang, locale, plainTags: true })

  // 小红书/抖音正文末行附回话题（保留尾随空格防 Slate blur 误改）
  const appendTopics = (rec, rawPath) => {
    const hashLine = rec.topics.map((t) => `#${t}`).join(' ')
    const body = rec.body.includes('#') ? rec.body : [rec.body, hashLine].filter(Boolean).join('\n')
    return { ...rec, body, source: rawPath }
  }

  return manifest.buildManifest(
    {
      xiaohongshu: {
        copy: join(publishDir, 'xiaohongshu.md'),
        entries: [appendTopics(xhsRec, join(publishDir, 'xiaohongshu.md'))],
        video: () => `out/${slug}_portrait.mp4`,
        cover: () => 'cover_t34.png',
      },
      douyin: {
        copy: join(publishDir, 'douyin.md'),
        entries: [appendTopics(dyRec, join(publishDir, 'douyin.md'))],
        video: () => `out/${slug}_portrait.mp4`,
        cover: () => 'cover_t34.png',
      },
      bilibili: {
        copy: join(publishDir, 'bilibili.md'),
        entries: [biliRec],
        video: () => `out/${slug}_landscape.mp4`,
        cover: () => 'cover_lc.png',
        tags: () => biliRec.topics,
      },
    },
    join(publishDir, 'manifest.json'),
  )
}
