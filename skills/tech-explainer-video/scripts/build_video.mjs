#!/usr/bin/env node
// build_video.mjs — tech-explainer-video 的成片产线。
//
// 一条命令：storyboard → 逐 beat 旁白（core 的 edge-tts 缓存）→ 按旁白实测时长排时间线 →
// HTML 舞台每 beat 的入场动画逐帧截图 + 定格帧 → 逐 beat 片段 → 拼接 + 旁白轨混流 → 机检。
//
// 设计要点（见 references/production-playbook.md）：
// - 时长由 TTS 的末词时间派生（effectiveDur），不手填；帧对齐到 30fps（每帧 1600 个 48k 采样）。
// - 动画是确定性的：WAAPI + seek(t)，每 beat 只截「入场动画窗口」的帧，其余用一张定格帧补齐。
// - 逐 beat 片段缓存：缓存键 = beat 内容 + 舞台模板内容 + 帧数；改一个 beat 只重渲那一条。
// - 音频在 Node 里按采样拼 PCM：裁尾、补静音、逐 beat 对齐到帧边界，零漂移。
// - 外部程序（浏览器 / 编码器 / 探测工具）一律走 @feuille/core 的 platform 解析，不写死路径。
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

import { synthCached, effectiveDur, platform, dsp, framesFor } from '../../../packages/core/src/index.ts'
import { loadStoryboard, normalizeStoryboard, storyboardStats } from './lib/storyboard.mjs'
import { runChecks, printReport } from './check_video.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = join(HERE, '..')
const ROOT = join(SKILL_DIR, '..', '..')
const STAGE_HTML = join(SKILL_DIR, 'assets', 'template', 'stage.html')
const SAMPLE_RATE = 48000
const SAMPLES_PER_FRAME = SAMPLE_RATE / 30 // 30fps 下每帧 1600 采样（fps 变了会重算）

// 本脚本接受的旗标（与 SKILL.md 旗标表同源；写成字符串字面量，仓库门禁「旗标词表 ↔ SKILL.md」才看得见）。
// 不认识的 --xxx 直接报错退出 2 —— 拼错旗标不许静默被当成「没有传」。
const FLAGS = new Map([
  ['storyboard', '--storyboard'], ['out', '--out'], ['facts', '--facts'], ['only', '--only'],
  ['force', '--force'], ['voice', '--voice'], ['rate', '--rate'], ['pitch', '--pitch'],
  ['fps', '--fps'], ['no-check', '--no-check'],
])

function parseArgs(argv) {
  const out = { _: [], unknown: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      if (!FLAGS.has(k)) { out.unknown.push(a); continue }
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) { out[k] = next; i++ } else { out[k] = true }
    } else out._.push(a)
  }
  return out
}

function sha(s, n = 12) {
  return createHash('sha256').update(s, 'utf8').digest('hex').slice(0, n)
}

async function mapLimit(items, limit, fn) {
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const idx = cursor++
      if (idx >= items.length) return
      await fn(items[idx], idx)
    }
  })
  await Promise.all(workers)
}

function loadPlaywright() {
  const candidates = [
    () => createRequire(import.meta.url)('playwright'),
    () => createRequire(join(ROOT, 'packages', 'publish', 'package.json'))('playwright'),
  ]
  const errors = []
  for (const load of candidates) {
    try { return load() } catch (e) { errors.push(String(e && e.message || e)) }
  }
  throw new Error('缺 playwright（可选依赖未装）：在 packages/publish 下装好可选依赖后再跑。原始错误：' + errors.join(' | '))
}

/** 把一段 mp3 解码为 48k 单声道 s16le PCM。 */
function decodePcm(encoder, mp3Path) {
  return execFileSync(encoder, [
    '-hide_banner', '-loglevel', 'error', '-i', mp3Path,
    '-f', 's16le', '-ac', '1', '-ar', String(SAMPLE_RATE), 'pipe:1',
  ], { maxBuffer: 1 << 30 })
}

/** 逐 beat 片段：动画帧序列 + 定格帧，帧数被 -frames:v 钉死，零漂移。 */
function encodeClip(encoder, { beatDir, clipPath, animFrames, totalFrames, fps, holdFrames }) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error']
  if (animFrames > 0) args.push('-framerate', String(fps), '-start_number', '0', '-i', join(beatDir, 'anim', '%04d.png'))
  if (holdFrames > 0) args.push('-loop', '1', '-framerate', String(fps), '-i', join(beatDir, 'hold.png'))
  let fc
  if (animFrames > 0 && holdFrames > 0) {
    fc = `[0:v]setpts=PTS-STARTPTS[a];[1:v]trim=end_frame=${holdFrames},setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0,format=yuv420p[v]`
  } else {
    fc = '[0:v]setpts=PTS-STARTPTS,format=yuv420p[v]'
  }
  args.push(
    '-filter_complex', fc, '-map', '[v]', '-frames:v', String(totalFrames), '-r', String(fps),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', String(fps * 2),
    '-pix_fmt', 'yuv420p', '-video_track_timescale', String(fps * 1000), '-an', clipPath,
  )
  execFileSync(encoder, args, { stdio: ['ignore', 'pipe', 'pipe'] })
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.unknown.length) {
    console.error(`未知旗标：${args.unknown.join(' ')}（可用：${[...FLAGS.values()].join(' ')}）`)
    process.exit(2)
  }
  if (!args.storyboard) {
    console.error('用法：tsx build_video.mjs --storyboard <file.json|dir> [--out <dir>] [--only b01,b02] [--voice ...] [--rate +8%] [--pitch +0Hz] [--fps 30]')
    process.exit(2)
  }
  const raw = loadStoryboard(resolve(String(args.storyboard)))
  const { ok, errors, storyboard } = normalizeStoryboard(raw)
  if (!ok) {
    console.error('storyboard 校验失败：\n  - ' + errors.join('\n  - '))
    process.exit(2)
  }
  const meta = storyboard.meta
  const { beats, chapters } = storyboard
  const usedChapters = new Set(beats.map((b) => b.chapter).filter((c) => c != null))
  const emptyChapters = chapters.map((c, i) => i).filter((i) => !usedChapters.has(i))
  if (emptyChapters.length) {
    console.error(`章节没有 beat：${emptyChapters.map((i) => chapters[i].label).join('、')}（章节条需要每段都有内容）`)
    process.exit(2)
  }
  const fps = Number(args.fps || meta.fps)
  if (fps !== 30 && fps !== 25 && fps !== 24 && fps !== 60) {
    console.error(`fps=${fps} 不支持（24/25/30/60）`)
    process.exit(2)
  }
  const spf = SAMPLE_RATE / fps
  const outDir = resolve(args.out ? String(args.out) : join(ROOT, 'examples', meta.slug))
  const buildDir = join(outDir, 'build')
  const ttsDir = join(buildDir, 'tts')
  const beatsDir = join(buildDir, 'beats')
  const clipsDir = join(buildDir, 'clips')
  const framesDir = join(outDir, 'frames')
  for (const d of [outDir, buildDir, ttsDir, beatsDir, clipsDir, framesDir]) mkdirSync(d, { recursive: true })

  const browserPath = platform.browserPath()
  const encoder = platform.ffmpeg()
  const prober = platform.ffprobe()
  if (!browserPath) { console.error('找不到可用浏览器（platform.browserPath() 为空）'); process.exit(2) }
  if (!encoder || !prober) { console.error('找不到编码/探测工具（platform 解析为空）'); process.exit(2) }

  const tts = {
    voice: String(args.voice || meta.tts.voice),
    rate: String(args.rate || meta.tts.rate),
    pitch: String(args.pitch || meta.tts.pitch),
  }
  const only = args.only ? new Set(String(args.only).split(',').map((s) => s.trim()).filter(Boolean)) : null
  const force = Boolean(args.force)
  const STAGE_VENDOR = join(dirname(STAGE_HTML), 'vendor', 'three.min.js')
  const stageHash = sha(readFileSync(STAGE_HTML, 'utf8') + '\n--vendor--\n' + (existsSync(STAGE_VENDOR) ? readFileSync(STAGE_VENDOR, 'utf8') : ''), 10)
  const stats = storyboardStats(storyboard)
  console.log(`[build] ${meta.slug}：${stats.beats} beats / ${stats.chapters} chapters / ${stats.chars} 字 → ${outDir}`)

  // 复制一份 storyboard 到产物目录（check 按它核对 manifest；也让产物自包含）
  writeFileSync(join(outDir, 'storyboard.json'), JSON.stringify({ meta, chapters, beats }, null, 1), 'utf8')
  // facts.json：与 storyboard 同目录（文件形态取 dirname；目录形态先查目录本身，再查上一级），或 --facts 显式指定
  const sbTarget = resolve(String(args.storyboard))
  const isDirSb = statSync(sbTarget).isDirectory()
  const factsCandidates = isDirSb
    ? [join(sbTarget, 'facts.json'), join(dirname(sbTarget), 'facts.json')]
    : [join(dirname(sbTarget), 'facts.json')]
  const factsSrc = args.facts ? resolve(String(args.facts)) : factsCandidates.find((p) => existsSync(p))
  if (factsSrc && existsSync(factsSrc)) copyFileSync(factsSrc, join(outDir, 'facts.json'))
  else if (args.facts) { console.error(`--facts 指定的文件不存在：${factsSrc}`); process.exit(2) }

  // ---------- ① 旁白：全部 beat 走 core 的内容寻址缓存 ----------
  const t0 = Date.now()
  const hits = new Array(beats.length)
  let nNew = 0
  let nHit = 0
  await mapLimit(beats.map((b, i) => i), 4, async (i) => {
    const b = beats[i]
    const hit = await synthCached(b.say, tts.voice, tts.rate, tts.pitch, ttsDir)
    hits[i] = hit
    if (hit.state === 'NEW') nNew++
    else nHit++
  })
  console.log(`[tts] ${nNew} 新合成 / ${nHit} 命中缓存（${((Date.now() - t0) / 1000).toFixed(1)}s，voice=${tts.voice} rate=${tts.rate} pitch=${tts.pitch}）`)

  // ---------- ② 时长：effectiveDur（末词 end + 0.2s，封顶探针时长）→ 帧数 ----------
  const timing = beats.map((b, i) => {
    const hit = hits[i]
    const trim = effectiveDur(hit.words, hit.duration, b.say)
    const baseFrames = Math.max(1, framesFor(trim + b.hold, fps))
    return { trim, baseFrames }
  })

  // ---------- ③ 舞台：只重渲「缓存键变了」的 beat ----------
  const browser = await (async () => {
    const needRender = beats.some((b, i) => {
      const side = join(clipsDir, `${b.id}.json`)
      if (force || !only || only.has(b.id)) {
        if (!existsSync(side) || !existsSync(join(clipsDir, `${b.id}.mp4`))) return true
        const rec = JSON.parse(readFileSync(side, 'utf8'))
        return rec.hash !== clipHash(b, timing[i].baseFrames)
      }
      return false
    })
    if (!needRender) return null
    const pw = loadPlaywright()
    const b = await pw.chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--disable-gpu', ...platform.HEADLESS_FLAGS, '--force-device-scale-factor=1'],
    })
    const page = await b.newPage({ viewport: { width: meta.width, height: meta.height }, deviceScaleFactor: 1 })
    await page.goto(pathToFileURL(STAGE_HTML).href)
    await page.evaluate((ch) => { window.STAGE.setChapters(ch) }, chapters)
    await page.evaluate(() => document.fonts.ready)
    return { b, page }
  })()

  function clipHash(b, baseFrames) {
    return sha(JSON.stringify({ beat: b, baseFrames, fps, w: meta.width, h: meta.height, stageHash }), 12)
  }

  const t1 = Date.now()
  let rendered = 0
  let reused = 0
  const records = new Array(beats.length)
  const tailFrames = Math.round(0.25 * fps)
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i]
    const baseFrames = timing[i].baseFrames
    const hash = clipHash(b, baseFrames)
    const clipPath = join(clipsDir, `${b.id}.mp4`)
    const sidePath = join(clipsDir, `${b.id}.json`)
    const wantBuild = !only || only.has(b.id)
    if (!wantBuild) {
      if (!existsSync(clipPath) || !existsSync(sidePath)) {
        throw new Error(`--only 未列出 ${b.id}，但 ${clipPath} 或 sidecar 不存在（先全量渲染一次再按条调试）`)
      }
      records[i] = JSON.parse(readFileSync(sidePath, 'utf8'))
      reused++
      continue
    }
    if (!force && existsSync(clipPath) && existsSync(sidePath)) {
      const rec = JSON.parse(readFileSync(sidePath, 'utf8'))
      if (rec.hash === hash) { records[i] = rec; reused++; continue }
    }
    if (!browser) throw new Error(`内部错误：beat ${b.id} 需要渲染但浏览器未启动`)
    const beatDir = join(beatsDir, b.id)
    rmSync(beatDir, { recursive: true, force: true })
    mkdirSync(join(beatDir, 'anim'), { recursive: true })
    const span = await browser.page.evaluate(({ beat, chapter }) => window.STAGE.mount(beat, chapter), { beat: b, chapter: b.chapter })
    const metrics = await browser.page.evaluate(() => window.STAGE.measure())
    const animFrames = span > 0.001 ? framesFor(span, fps) : 0
    const totalFrames = Math.max(baseFrames, animFrames + tailFrames)
    for (let k = 0; k < animFrames; k++) {
      await browser.page.evaluate((t) => window.STAGE.seek(t), k / fps)
      await browser.page.screenshot({ path: join(beatDir, 'anim', `${String(k).padStart(4, '0')}.png`), type: 'png' })
    }
    await browser.page.evaluate((t) => window.STAGE.seek(t), span + 0.05)
    await browser.page.screenshot({ path: join(beatDir, 'hold.png'), type: 'png' })
    const holdFrames = totalFrames - animFrames
    encodeClip(encoder, { beatDir, clipPath, animFrames, totalFrames, fps, holdFrames })
    const rec = {
      id: b.id, hash, frames: totalFrames, animFrames, span: Number(span.toFixed(3)),
      overflow: metrics.overflow, caption: metrics.caption, captionChars: metrics.captionChars,
    }
    writeFileSync(sidePath, JSON.stringify(rec), 'utf8')
    records[i] = rec
    rendered++
    if (rendered % 10 === 0) console.log(`[stage] 已渲染 ${rendered} 条（最近 ${b.id}：${animFrames}+${holdFrames} 帧，span ${span.toFixed(2)}s）`)
  }
  if (browser) await browser.b.close()
  console.log(`[stage] 渲染 ${rendered} 条 / 复用 ${reused} 条（${((Date.now() - t1) / 1000).toFixed(1)}s）`)

  // ---------- ④ 时间线 ----------
  let cursor = 0
  const timeline = beats.map((b, i) => {
    const rec = records[i]
    const startFrame = cursor
    cursor += rec.frames
    return { b, rec, startFrame, endFrame: cursor, startSec: startFrame / fps, endSec: cursor / fps }
  })
  const totalFrames = cursor
  const totalDur = totalFrames / fps

  // ---------- ⑤ 旁白轨：逐 beat 裁尾 + 补静音，按采样拼 PCM（零漂移） ----------
  const t2 = Date.now()
  const pcmAll = Buffer.alloc(totalFrames * spf * 2)
  const rmsDb = []
  for (let i = 0; i < beats.length; i++) {
    const { b, rec, startFrame } = timeline[i]
    const pcm = decodePcm(encoder, hits[i].mp3)
    const takeSamples = Math.min(Math.floor(timing[i].trim * SAMPLE_RATE), Math.floor(pcm.length / 2))
    const dstByte = startFrame * spf * 2
    pcm.copy(pcmAll, dstByte, 0, takeSamples * 2)
    let sum = 0
    for (let s = 0; s < takeSamples; s++) {
      const x = pcm.readInt16LE(s * 2) / 32768
      sum += x * x
    }
    const rms = takeSamples > 0 ? Math.sqrt(sum / takeSamples) : 0
    rmsDb.push(rms > 0 ? Number((20 * Math.log10(rms)).toFixed(1)) : -999)
    if (rec.overflow && rec.overflow.length) {
      console.log(`[layout] ⚠ ${b.id} ${b.template} 溢出：${rec.overflow.map((o) => `${o.kind}:${o.text}`).join(' / ')}`)
    }
  }
  const wavPath = join(buildDir, 'voice.wav')
  dsp.writeWav(wavPath, pcmAll, { sampleRate: SAMPLE_RATE, channels: 1, bitsPerSample: 16 })
  console.log(`[audio] voice.wav ${totalFrames} 帧 / ${totalDur.toFixed(2)}s / 48k 单声道（${((Date.now() - t2) / 1000).toFixed(1)}s）`)

  // ---------- ⑥ 拼接 + 混流 ----------
  const t3 = Date.now()
  const listPath = join(buildDir, 'clips.txt')
  writeFileSync(listPath, timeline.map(({ b }) => `file '${join(clipsDir, `${b.id}.mp4`).replace(/\\/g, '/')}'`).join('\n') + '\n', 'utf8')
  const videoPath = join(outDir, 'video.mp4')
  execFileSync(encoder, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', listPath,
    '-i', wavPath,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy',
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', String(SAMPLE_RATE), '-ac', '2', '-c:a', 'aac', '-b:a', '160k',
    '-t', totalDur.toFixed(3),
    '-movflags', '+faststart', videoPath,
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  console.log(`[mux] video.mp4（${((Date.now() - t3) / 1000).toFixed(1)}s）`)

  // ---------- ⑦ 章节关键帧（从成片抽，验编码后画面） ----------
  for (let ci = 0; ci < chapters.length; ci++) {
    const t = timeline.find((x) => x.b.chapter === ci)
    if (!t) continue
    const at = t.startSec + Math.min(t.endSec - t.startSec - 0.05, 0.6 + (t.endSec - t.startSec) * 0.35)
    const name = `chapter-${String(ci + 1).padStart(2, '0')}.jpg`
    execFileSync(encoder, ['-y', '-hide_banner', '-loglevel', 'error', '-ss', at.toFixed(3), '-i', videoPath, '-frames:v', '1', '-q:v', '2', join(framesDir, name)], { stdio: ['ignore', 'pipe', 'pipe'] })
  }

  // ---------- ⑧ manifest / layout ----------
  const manifest = {
    schema: 1,
    slug: meta.slug,
    title: meta.title || meta.slug,
    spec: { width: meta.width, height: meta.height, fps, videoCodec: 'h264', audioCodec: 'aac', sampleRate: SAMPLE_RATE, channels: 2 },
    tts,
    durationSec: Number(totalDur.toFixed(4)),
    frames: totalFrames,
    video: 'video.mp4',
    chapters: chapters.map((c, ci) => {
      const inCh = timeline.filter((x) => x.b.chapter === ci)
      return {
        index: ci, id: c.id, label: c.label,
        startFrame: inCh.length ? inCh[0].startFrame : null,
        endFrame: inCh.length ? inCh[inCh.length - 1].endFrame : null,
        startSec: inCh.length ? Number(inCh[0].startSec.toFixed(3)) : null,
        endSec: inCh.length ? Number(inCh[inCh.length - 1].endSec.toFixed(3)) : null,
      }
    }),
    beats: timeline.map((x, i) => ({
      index: i, id: x.b.id, chapter: x.b.chapter, template: x.b.template,
      startFrame: x.startFrame, frames: x.rec.frames, animFrames: x.rec.animFrames,
      startSec: Number(x.startSec.toFixed(3)), endSec: Number(x.endSec.toFixed(3)),
      caption: x.b.caption, say: x.b.say, hold: x.b.hold, source: x.b.source,
      clip: `build/clips/${x.b.id}.mp4`, rmsDb: rmsDb[i],
    })),
  }
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1), 'utf8')
  const layout = {
    stageHash,
    beats: timeline.map((x) => ({
      id: x.b.id, template: x.b.template, caption: x.rec.caption, captionChars: x.rec.captionChars,
      overflow: x.rec.overflow || [],
    })),
  }
  writeFileSync(join(buildDir, 'layout.json'), JSON.stringify(layout, null, 1), 'utf8')

  // ---------- ⑨ 机检 ----------
  if (args['no-check']) {
    console.log('[check] 跳过（--no-check）')
  } else {
    const res = await runChecks(outDir, { encoder, prober })
    printReport(res)
    if (!res.pass) process.exit(1)
  }
  console.log(`[done] ${videoPath}  ${(statSync(videoPath).size / 1048576).toFixed(2)} MB / ${totalDur.toFixed(1)}s / ${totalFrames} 帧`)
}

main().catch((e) => {
  console.error('[build] 失败：' + (e && e.stack ? e.stack : e))
  process.exit(1)
})
