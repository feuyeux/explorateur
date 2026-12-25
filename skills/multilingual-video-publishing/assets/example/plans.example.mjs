// plans.example.mjs — 发布清单构建示例（TS / ESM；消费 @feuille/core manifest 唯一实现）
//
// 演示如何把 publish-copy 产出的三平台 H2 发布词（publish/{xiaohongshu,douyin,bilibili}.md）
// 直接转为 manifest.json，并在发布前完成素材存在性校验。
// 跑法：pnpm exec tsx skills/multilingual-video-publishing/assets/example/plans.example.mjs <项目目录> <slug>
import { join, resolve } from 'node:path'

import { manifest } from '../../../../packages/core/src/index.ts'

const projectDir = resolve(process.argv[2] ?? 'examples/demo')
const slug = process.argv[3] ?? 'demo'
const publishDir = join(projectDir, 'publish')

const xhs = manifest.parseH2Copy(join(publishDir, 'xiaohongshu.md'), { order: 1, lang: '多语种', locale: 'zh-CN' })
const dy = manifest.parseH2Copy(join(publishDir, 'douyin.md'), { order: 1, lang: '多语种', locale: 'zh-CN' })
const bili = manifest.parseH2Copy(join(publishDir, 'bilibili.md'), { order: 1, lang: '多语种', locale: 'zh-CN', plainTags: true })

process.chdir(projectDir)
const [man, problems] = manifest.buildManifest(
  {
    xiaohongshu: { copy: join(publishDir, 'xiaohongshu.md'), entries: [xhs], video: () => `out/${slug}_portrait.mp4`, cover: () => 'cover_t34.png' },
    douyin: { copy: join(publishDir, 'douyin.md'), entries: [dy], video: () => `out/${slug}_portrait.mp4`, cover: () => 'cover_t34.png' },
    bilibili: { copy: join(publishDir, 'bilibili.md'), entries: [bili], video: () => `out/${slug}_landscape.mp4`, cover: () => 'cover_lc.png', tags: () => bili.topics },
  },
  join(publishDir, 'manifest.json'),
)

console.log('manifest entries:', Object.fromEntries(Object.entries(man).map(([k, v]) => [k, v.length])))
if (problems.length > 0) {
  for (const p of problems) console.error('PROBLEM:', p)
  process.exit(1)
}
