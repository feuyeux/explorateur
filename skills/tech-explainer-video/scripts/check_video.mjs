#!/usr/bin/env node
// check_video.mjs — 成片产物的机检（确定性、纯读盘；--self-test 反向验证）。
//
// 判据全部落在产物文件上：manifest / storyboard / layout / facts / clips / frames / video.mp4。
// 每一条 row 有稳定 id，反向验证按 id 断言「哪个凿洞被哪条判据抓到」。
// 冒烟自检：`tsx check_video.mjs --self-test` —— 先合成一棵好树必须 PASS，再逐个凿洞必须 FAIL。
import { existsSync, readFileSync, statSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'

import { audio, platform } from '../../../packages/core/src/index.ts'
import { normalizeStoryboard, LIMITS } from './lib/storyboard.mjs'

const MAX_STREAM_DIFF = 0.06 // 音画时长差上限（秒）
const MIN_BEAT_RMS_DB = -45 // 每条 beat 旁白的最低 RMS 电平

function parseRatio(s) {
  const m = /^(\d+)\/(\d+)$/.exec(String(s || ''))
  if (!m) return NaN
  return Number(m[1]) / Number(m[2])
}

function probe(_prober, file) {
  return audio.probeStreams(file)
}

/** 解码成 96×54 灰度，只看舞台区（去掉底部字幕与章节条）。返回 { mean, std, ink }。 */
function frameStats(encoder, file) {
  const raw = execFileSync(encoder, [
    '-hide_banner', '-loglevel', 'error', '-i', file,
    '-vf', 'scale=96:54,format=gray', '-f', 'rawvideo', 'pipe:1',
  ], { maxBuffer: 1 << 22 })
  const rows = Math.floor(54 * 0.85)
  let n = 0
  let sum = 0
  let sum2 = 0
  let ink = 0
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < 96; x++) {
      const p = raw[y * 96 + x]
      n++
      sum += p
      sum2 += p * p
      if (p > 20) ink++
    }
  }
  const mean = sum / n
  const std = Math.sqrt(Math.max(0, sum2 / n - mean * mean))
  return { mean: Number(mean.toFixed(2)), std: Number(std.toFixed(2)), ink: Number((ink / n).toFixed(4)) }
}

function nonBlank(s) {
  return s.mean >= 0.3 && s.std >= 1.2
}

function safeJson(path) {
  try { return { ok: true, value: JSON.parse(readFileSync(path, 'utf8')) } } catch (e) { return { ok: false, value: null, error: String(e && e.message || e) } }
}

export async function runChecks(dir, opts = {}) {
  const root = resolve(dir)
  // 外部程序走 core 的 platform resolver；opts.encoder / opts.prober 只给自检与调用方注入用。
  const encoder = opts.encoder || platform.ffmpeg()
  const prober = opts.prober || platform.ffprobe()
  const rows = []
  const add = (id, ok, name, detail = '') => { rows.push({ id, ok: Boolean(ok), name, detail: String(detail || '') }) }

  // ---------- manifest ----------
  const man = safeJson(join(root, 'manifest.json'))
  const m = man.value || {}
  const specOk = Boolean(m.slug && m.spec && Number.isFinite(m.spec.width) && Number.isFinite(m.spec.height)
    && Number.isFinite(m.spec.fps) && Number.isFinite(m.frames) && Number.isFinite(m.durationSec)
    && typeof m.video === 'string' && Array.isArray(m.chapters) && Array.isArray(m.beats) && m.beats.length > 0)
  add('manifest', man.ok && specOk, 'manifest.json 可解析且字段齐全', man.ok ? '缺字段或 beats 为空' : man.error)
  const beats = Array.isArray(m.beats) ? m.beats : []
  const chapters = Array.isArray(m.chapters) ? m.chapters : []
  const fps = Number(m.spec && m.spec.fps) || 30
  const totalFrames = Number(m.frames) || 0

  // ---------- storyboard（产物内副本，与 manifest 对账） ----------
  const sbPath = join(root, 'storyboard.json')
  const sbRaw = existsSync(sbPath) ? safeJson(sbPath) : { ok: false, error: '缺失' }
  let sb = null
  let sbErrors = []
  if (sbRaw.ok) {
    const n = normalizeStoryboard(sbRaw.value || {})
    if (n.ok) sb = n.storyboard
    else sbErrors = n.errors
  }
  const sbMismatch = []
  if (sb && sb.beats.length !== beats.length) sbMismatch.push(`beat 数 ${sb.beats.length} ≠ manifest ${beats.length}`)
  if (sb && sb.chapters.length !== chapters.length) sbMismatch.push(`chapter 数 ${sb.chapters.length} ≠ manifest ${chapters.length}`)
  if (sb) {
    sb.beats.forEach((b, i) => {
      const mb = beats[i]
      if (!mb) return
      if (mb.id !== b.id) sbMismatch.push(`beats[${i}].id ${mb.id} ≠ ${b.id}`)
      if (mb.caption !== b.caption) sbMismatch.push(`${b.id} 字幕不一致`)
      if (mb.template !== b.template) sbMismatch.push(`${b.id} 模板不一致`)
      if (mb.chapter !== b.chapter) sbMismatch.push(`${b.id} 章节不一致`)
    })
    sb.chapters.forEach((c, i) => {
      if (!chapters[i] || chapters[i].label !== c.label) sbMismatch.push(`chapters[${i}] 标签不一致`)
    })
  }
  add('storyboard', sbRaw.ok && sb && sbMismatch.length === 0,
    'storyboard.json 合法且与 manifest 的 beat 顺序 / 字幕 / 模板 / 章节一致',
    !sbRaw.ok ? `storyboard.json ${sbRaw.error || '缺失'}` : (sbErrors.slice(0, 3).join('；') || sbMismatch.slice(0, 3).join('；')))

  // ---------- 成片文件 ----------
  const videoPath = join(root, m.video || 'video.mp4')
  const videoOk = existsSync(videoPath) && statSync(videoPath).size > 1000
  add('video', videoOk, '成片 video.mp4 存在且非空', videoOk ? '' : '不存在或过小')

  let info = null
  let probeErr = ''
  if (videoOk) {
    try { info = probe(prober, videoPath) } catch (e) { probeErr = String(e && e.message || e) }
  }
  const streams = info && Array.isArray(info.streams) ? info.streams : []
  const vs = streams.find((s) => s.codec_type === 'video') || {}
  const as = streams.find((s) => s.codec_type === 'audio') || {}

  // ---------- 规格 ----------
  const specDiff = []
  if (!info) specDiff.push(probeErr || '无法探测成片')
  else {
    if (vs.codec_name !== 'h264') specDiff.push(`视频编码 ${vs.codec_name}`)
    if (m.spec && (vs.width !== m.spec.width || vs.height !== m.spec.height)) specDiff.push(`分辨率 ${vs.width}×${vs.height} ≠ ${m.spec.width}×${m.spec.height}`)
    if (vs.pix_fmt !== 'yuv420p') specDiff.push(`像素格式 ${vs.pix_fmt}`)
    // avg_frame_rate 会被封装层按毫秒量化（508 帧 / 16.933s = 29.99988），只做容差；r_frame_rate 必须精确
    if (Math.abs(parseRatio(vs.avg_frame_rate) - fps) > 0.02) specDiff.push(`平均帧率 ${vs.avg_frame_rate} ≠ ${fps}`)
    if (Math.abs(parseRatio(vs.r_frame_rate) - fps) > 1e-6) specDiff.push(`r_frame_rate ${vs.r_frame_rate}`)
  }
  add('spec', specDiff.length === 0, `成片规格：h264 ${m.spec ? m.spec.width + '×' + m.spec.height : ''} ${fps}fps yuv420p`, specDiff.join('；'))

  // ---------- 帧数 ----------
  const frameDiff = []
  if (!info) frameDiff.push('无法探测成片')
  else {
    if (String(vs.nb_frames) !== String(totalFrames)) frameDiff.push(`nb_frames ${vs.nb_frames} ≠ manifest ${totalFrames}`)
    const vdur = Number(vs.duration)
    if (!Number.isFinite(vdur) || Math.abs(vdur - totalFrames / fps) > 0.07) frameDiff.push(`视频流时长 ${vs.duration} ≠ ${(totalFrames / fps).toFixed(3)}`)
    const fdur = Number(info.format && info.format.duration)
    if (!Number.isFinite(fdur) || Math.abs(fdur - Number(m.durationSec)) > 0.1) frameDiff.push(`容器时长 ${fdur} ≠ manifest ${m.durationSec}`)
  }
  add('frames', frameDiff.length === 0, '成片帧数 / 时长与 manifest 一致', frameDiff.join('；'))

  // ---------- 音频流 ----------
  const audioDiff = []
  if (!info) audioDiff.push('无法探测成片')
  else {
    if (as.codec_name !== 'aac') audioDiff.push(`音频编码 ${as.codec_name || '无'}`)
    if (String(as.sample_rate) !== '48000') audioDiff.push(`采样率 ${as.sample_rate}`)
    if (Number(as.channels) !== 2) audioDiff.push(`声道 ${as.channels}`)
    const vdur = Number(vs.duration)
    const adur = Number(as.duration)
    if (!Number.isFinite(adur) || !Number.isFinite(vdur) || Math.abs(adur - vdur) > MAX_STREAM_DIFF) audioDiff.push(`音画流时长差 ${Number.isFinite(adur) && Number.isFinite(vdur) ? Math.abs(adur - vdur).toFixed(3) : '?'}s > ${MAX_STREAM_DIFF}s`)
  }
  add('audio', audioDiff.length === 0, `音频流：aac 48000Hz 双声道，音画流时长差 ≤ ${MAX_STREAM_DIFF}s`, audioDiff.join('；'))

  // ---------- 时间线连续性 ----------
  const tlDiff = []
  let cur = 0
  const seenIds = new Set()
  beats.forEach((b, i) => {
    if (b.index !== i) tlDiff.push(`beats[${i}].index=${b.index}`)
    if (!(Number.isInteger(b.frames) && b.frames > 0)) tlDiff.push(`${b.id} frames=${b.frames}`)
    if (b.startFrame !== cur) tlDiff.push(`${b.id} startFrame ${b.startFrame} ≠ 累计 ${cur}`)
    if (Number.isInteger(b.animFrames) && b.animFrames > b.frames) tlDiff.push(`${b.id} animFrames ${b.animFrames} > frames ${b.frames}`)
    if (b.endSec != null && Math.abs(b.endSec - (b.startFrame + b.frames) / fps) > 0.002) tlDiff.push(`${b.id} endSec 不一致`)
    if (seenIds.has(b.id)) tlDiff.push(`重复 id ${b.id}`)
    seenIds.add(b.id)
    cur += Number.isInteger(b.frames) ? b.frames : 0
  })
  if (cur !== totalFrames) tlDiff.push(`累计帧 ${cur} ≠ manifest.frames ${totalFrames}`)
  add('timeline', tlDiff.length === 0, 'beat 时间线首尾相接、无洞无重叠，累计帧 = manifest.frames', tlDiff.slice(0, 4).join('；'))

  // ---------- 章节映射 ----------
  const chDiff = []
  if (sb) {
    for (let ci = 0; ci < sb.chapters.length; ci++) {
      const cb = beats.filter((b) => b.chapter === ci)
      const ch = chapters[ci]
      if (!ch) { chDiff.push(`chapters[${ci}] 缺失`); continue }
      if (!cb.length) { chDiff.push(`章节「${sb.chapters[ci].label}」没有 beat`); continue }
      const s = cb[0].startFrame
      const e = cb[cb.length - 1].startFrame + cb[cb.length - 1].frames
      if (ch.startFrame !== s || ch.endFrame !== e) chDiff.push(`章节「${ch.label}」区间 [${ch.startFrame},${ch.endFrame}) ≠ beat 推导 [${s},${e})`)
      const idxs = beats.map((b, i) => (b.chapter === ci ? i : -1)).filter((i) => i >= 0)
      if (idxs[idxs.length - 1] - idxs[0] + 1 !== idxs.length) chDiff.push(`章节「${ch.label}」的 beat 不连续`)
      const prev = ci > 0 ? chapters[ci - 1] : null
      if (prev && prev.endFrame != null && s < prev.endFrame) chDiff.push(`章节「${ch.label}」与上一章重叠`)
      if (ci === 0 && beats[0] && beats[0].chapter != null) {
        // 开场段（chapter=null）允许存在，但必须在第一章之前
      }
      for (let k = 0; k < idxs[0]; k++) {
        if (beats[k].chapter != null && beats[k].chapter > ci) chDiff.push(`beats[${k}] 章节倒序`)
      }
    }
    const nullsAfter = beats.findIndex((b, i) => b.chapter == null && i > 0 && beats.slice(0, i).some((x) => x.chapter != null))
    if (nullsAfter >= 0) chDiff.push(`beats[${nullsAfter}] chapter=null 出现在章节开始之后`)
  } else chDiff.push('无合法 storyboard')
  add('chapters', chDiff.length === 0, '章节区间与 beat 严格对应、单调不重叠，每章有内容', chDiff.slice(0, 4).join('；'))

  // ---------- 逐 beat 片段与定格帧 ----------
  const clipDiff = []
  for (const b of beats) {
    const cp = join(root, b.clip || '')
    if (!existsSync(cp) || statSync(cp).size < 500) clipDiff.push(`${b.id} 片段缺失`)
    const hp = join(root, 'build', 'beats', b.id, 'hold.png')
    if (!existsSync(hp) || statSync(hp).size < 500) clipDiff.push(`${b.id} hold.png 缺失`)
  }
  add('clips', clipDiff.length === 0, '每条 beat 的片段与定格帧都在', clipDiff.slice(0, 4).join('；'))

  // ---------- 版式 / 字幕 ----------
  const lay = safeJson(join(root, 'build', 'layout.json'))
  const layDiff = []
  if (!lay.ok) layDiff.push(`layout.json ${lay.error || '缺失'}`)
  else {
    const lb = Array.isArray(lay.value.beats) ? lay.value.beats : []
    if (lb.length !== beats.length) layDiff.push(`layout 条数 ${lb.length} ≠ beats ${beats.length}`)
    beats.forEach((b, i) => {
      const l = lb[i]
      if (!l) { layDiff.push(`${b.id} 无版式记录`); return }
      if (l.id !== b.id) layDiff.push(`layout[${i}].id ${l.id} ≠ ${b.id}`)
      if (l.caption !== b.caption) layDiff.push(`${b.id} 版式记录的字幕与 manifest 不一致`)
      const chars = Array.from(String(b.caption || '')).length
      if (chars > LIMITS.maxCaptionChars) layDiff.push(`${b.id} 字幕 ${chars} 字 > ${LIMITS.maxCaptionChars}`)
      if (chars === 0) layDiff.push(`${b.id} 字幕为空`)
      if (l.captionChars !== chars && Math.abs(Number(l.captionChars) - chars) > 1) layDiff.push(`${b.id} captionChars 不一致`)
      if (Array.isArray(l.overflow) && l.overflow.length) layDiff.push(`${b.id} 溢出：${l.overflow.map((o) => o.kind + ':' + (o.text || '')).join(',')}`)
    })
  }
  add('layout', layDiff.length === 0, '字幕不超宽、不超长，版式测量覆盖全部 beat 且无溢出', layDiff.slice(0, 4).join('；'))

  // ---------- 定格帧含墨（防黑帧） ----------
  const inkDiff = []
  if (encoder) {
    for (const b of beats) {
      const hp = join(root, 'build', 'beats', b.id, 'hold.png')
      if (!existsSync(hp)) { inkDiff.push(`${b.id} hold.png 缺失`); continue }
      try {
        const s = frameStats(encoder, hp)
        if (!nonBlank(s)) inkDiff.push(`${b.id} 空帧（mean=${s.mean} std=${s.std}）`)
      } catch (e) { inkDiff.push(`${b.id} 读帧失败`) }
    }
  } else inkDiff.push('无可用编码器，无法量帧')
  add('hold_ink', inkDiff.length === 0, '每条 beat 的定格帧舞台区含墨（不是纯黑帧）', inkDiff.slice(0, 4).join('；'))

  // ---------- 章节关键帧（从成片抽出） ----------
  const kfDiff = []
  const framesDir = join(root, 'frames')
  if (!existsSync(framesDir)) kfDiff.push('frames/ 缺失')
  else {
    const files = readdirSync(framesDir).filter((f) => /^chapter-\d+\.(jpg|png)$/.test(f)).sort()
    if (files.length < chapters.length) kfDiff.push(`关键帧 ${files.length} 张 < 章节 ${chapters.length}`)
    for (const f of files) {
      try {
        const s = frameStats(encoder, join(framesDir, f))
        if (!nonBlank(s)) kfDiff.push(`${f} 空帧`)
      } catch (e) { kfDiff.push(`${f} 读帧失败`) }
    }
  }
  add('keyframes', kfDiff.length === 0, '每章至少一张成片关键帧且含墨', kfDiff.slice(0, 4).join('；'))

  // ---------- 逐 beat 旁白电平 ----------
  const rmsDiff = []
  beats.forEach((b) => {
    if (typeof b.rmsDb !== 'number' || !Number.isFinite(b.rmsDb)) rmsDiff.push(`${b.id} rmsDb 缺失`)
    else if (b.rmsDb <= MIN_BEAT_RMS_DB) rmsDiff.push(`${b.id} rmsDb=${b.rmsDb} ≤ ${MIN_BEAT_RMS_DB}`)
  })
  add('audio_beats', rmsDiff.length === 0, `每条 beat 旁白非静音（rmsDb > ${MIN_BEAT_RMS_DB}）`, rmsDiff.slice(0, 4).join('；'))

  // ---------- 数字事实对账 ----------
  const factsPath = join(root, 'facts.json')
  const factsDiff = []
  const fb = existsSync(factsPath) ? safeJson(factsPath) : { ok: false, error: '缺失' }
  if (!fb.ok) factsDiff.push(`facts.json ${fb.error}`)
  else if (!Array.isArray(fb.value) || fb.value.length === 0) factsDiff.push('facts.json 必须是非空数组')
  else {
    const beatHay = new Map()
    for (const mb of beats) {
      let data = {}
      if (sb) {
        const sbb = sb.beats.find((x) => x.id === mb.id)
        if (sbb) data = sbb.data
      }
      beatHay.set(mb.id, [mb.say, mb.caption, mb.kicker || '', JSON.stringify(data)].join('\n'))
    }
    const seen = new Set()
    fb.value.forEach((f, i) => {
      const tag = `facts[${i}]${f && f.id ? ' ' + f.id : ''}`
      if (!f || !f.id) { factsDiff.push(`${tag} 缺 id`); return }
      if (seen.has(f.id)) factsDiff.push(`${tag} id 重复`)
      seen.add(f.id)
      if (typeof f.value !== 'string' || !f.value.trim()) { factsDiff.push(`${tag} 缺 value`); return }
      if (typeof f.source !== 'string' || !f.source.trim()) factsDiff.push(`${tag} 缺 source（必须能追溯到出处）`)
      const ids = Array.isArray(f.beats) ? f.beats : []
      if (!ids.length) { factsDiff.push(`${tag} 未引用任何 beat`); return }
      let anchored = false
      for (const id of ids) {
        if (!beatHay.has(id)) { factsDiff.push(`${tag} 引用了不存在的 beat ${id}`); continue }
        if (beatHay.get(id).includes(f.value)) anchored = true
      }
      if (!anchored) factsDiff.push(`${tag} 的值「${f.value}」在引用 beat 的旁白/字幕/画面数据里找不到`)
    })
  }
  add('facts', factsDiff.length === 0, '关键数字逐条锚定到引用 beat 且带来源', factsDiff.slice(0, 4).join('；'))

  return { dir: root, pass: rows.every((r) => r.ok), rows }
}

export function printReport(res) {
  const lines = res.rows.map((r) => `${r.ok ? '✔' : '✘'} ${r.id.padEnd(12)} ${r.name}${!r.ok && r.detail ? '  —— ' + r.detail : ''}`)
  console.log(lines.join('\n'))
  const bad = res.rows.filter((r) => !r.ok).length
  console.log(bad === 0 ? `\nPASS ${res.rows.length}/${res.rows.length}  ${res.dir}` : `\nFAIL ${bad}/${res.rows.length}  ${res.dir}`)
}

// ---------------------------------------------------------------- 反向验证（合成好树 + 凿洞）

function fixtureGoodTree(dir, ff, fp) {
  mkdirSync(join(dir, 'build', 'clips'), { recursive: true })
  mkdirSync(join(dir, 'build', 'beats'), { recursive: true })
  mkdirSync(join(dir, 'frames'), { recursive: true })
  const run = (args) => execFileSync(ff, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
  const beatDefs = [
    { id: 'b1', chapter: null, template: 'hero', say: '开场 2026', caption: '开场 2026' },
    { id: 'b2', chapter: 0, template: 'stats', say: '计算量只剩 27%', caption: '计算量只剩 27%' },
    { id: 'b3', chapter: 1, template: 'bullets', say: '第二条线索是 890 字节', caption: '第二条线索是 890 字节' },
  ]
  for (const b of beatDefs) {
    mkdirSync(join(dir, 'build', 'beats', b.id), { recursive: true })
    run(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-frames:v', '30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(dir, 'build', 'clips', `${b.id}.mp4`)])
    run(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-frames:v', '1', join(dir, 'build', 'beats', b.id, 'hold.png')])
  }
  writeFileSync(join(dir, 'build', 'clips.txt'), beatDefs.map((b) => `file '${join(dir, 'build', 'clips', b.id + '.mp4').replace(/\\/g, '/')}'`).join('\n') + '\n')
  run(['-f', 'concat', '-safe', '0', '-i', join(dir, 'build', 'clips.txt'), '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3:sample_rate=48000', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-t', '3.0', '-movflags', '+faststart', join(dir, 'video.mp4')])
  run(['-ss', '0.5', '-i', join(dir, 'video.mp4'), '-frames:v', '1', '-q:v', '2', join(dir, 'frames', 'chapter-01.jpg')])
  run(['-ss', '2.5', '-i', join(dir, 'video.mp4'), '-frames:v', '1', '-q:v', '2', join(dir, 'frames', 'chapter-02.jpg')])

  const meta = { slug: 'selftest', title: 'selftest', fps: 30, width: 1920, height: 1080, tts: { voice: 'zh-CN-YunxiNeural', rate: '+8%', pitch: '+0Hz' } }
  const chapters = [{ id: 'ch1', label: '甲' }, { id: 'ch2', label: '乙' }]
  const sb = {
    meta, chapters,
    beats: beatDefs.map((b) => ({ id: b.id, chapter: b.chapter, template: b.template, say: b.say, caption: b.caption, hold: 0.45, data: {}, source: 'test' })),
  }
  writeFileSync(join(dir, 'storyboard.json'), JSON.stringify(sb, null, 1))
  const manifest = {
    schema: 1, slug: 'selftest', title: 'selftest',
    spec: { width: 1920, height: 1080, fps: 30, videoCodec: 'h264', audioCodec: 'aac', sampleRate: 48000, channels: 2 },
    tts: meta.tts, durationSec: 3, frames: 90, video: 'video.mp4',
    chapters: [
      { index: 0, id: 'ch1', label: '甲', startFrame: 30, endFrame: 60, startSec: 1, endSec: 2 },
      { index: 1, id: 'ch2', label: '乙', startFrame: 60, endFrame: 90, startSec: 2, endSec: 3 },
    ],
    beats: beatDefs.map((b, i) => ({
      index: i, id: b.id, chapter: b.chapter, template: b.template,
      startFrame: i * 30, frames: 30, animFrames: 10,
      startSec: i * 1, endSec: i * 1 + 1,
      caption: b.caption, say: b.say, hold: 0.45, source: 'test',
      clip: `build/clips/${b.id}.mp4`, rmsDb: -20,
    })),
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1))
  writeFileSync(join(dir, 'build', 'layout.json'), JSON.stringify({
    stageHash: 'selftest',
    beats: beatDefs.map((b) => ({ id: b.id, template: b.template, caption: b.caption, captionChars: Array.from(b.caption).length, overflow: [] })),
  }, null, 1))
  writeFileSync(join(dir, 'facts.json'), JSON.stringify([
    { id: 'f1', value: '27%', beats: ['b2'], source: 'selftest 00:00' },
    { id: 'f2', value: '890 字节', beats: ['b3'], source: 'selftest 00:01' },
  ], null, 1))
  return dir
}

function blackPng(ff, path) {
  execFileSync(ff, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1920x1080', '-frames:v', '1', path], { stdio: ['ignore', 'pipe', 'pipe'] })
}

const HOLES = [
  { name: '删掉 manifest', expect: 'manifest', mutate: (d) => rmSync(join(d, 'manifest.json')) },
  { name: '删掉成片', expect: 'video', mutate: (d) => rmSync(join(d, 'video.mp4')) },
  { name: 'manifest.frames 与成片不符', expect: 'frames', mutate: (d) => editJson(join(d, 'manifest.json'), (m) => { m.frames += 5 }) },
  { name: '规格 fps 被改', expect: 'spec', mutate: (d) => editJson(join(d, 'manifest.json'), (m) => { m.spec.fps = 25 }) },
  { name: '缺一条 beat 片段', expect: 'clips', mutate: (d) => rmSync(join(d, 'build', 'clips', 'b2.mp4')) },
  { name: '时间线有洞', expect: 'timeline', mutate: (d) => editJson(join(d, 'manifest.json'), (m) => { m.beats[2].startFrame += 1 }) },
  { name: '章节区间错位', expect: 'chapters', mutate: (d) => editJson(join(d, 'manifest.json'), (m) => { m.chapters[1].startFrame += 3 }) },
  { name: '字幕与 storyboard 不一致', expect: 'storyboard', mutate: (d) => editJson(join(d, 'manifest.json'), (m) => { m.beats[1].caption = '被改过的字幕' }) },
  { name: '字幕溢出未处理', expect: 'layout', mutate: (d) => editJson(join(d, 'build', 'layout.json'), (l) => { l.beats[1].overflow = [{ kind: 'caption', text: 'x', need: 1900, have: 1840 }] }) },
  { name: '版式记录少一条', expect: 'layout', mutate: (d) => editJson(join(d, 'build', 'layout.json'), (l) => { l.beats.pop() }) },
  { name: '旁白静音', expect: 'audio_beats', mutate: (d) => editJson(join(d, 'manifest.json'), (m) => { m.beats[0].rmsDb = -999 }) },
  { name: 'rmsDb 缺失', expect: 'audio_beats', mutate: (d) => editJson(join(d, 'manifest.json'), (m) => { delete m.beats[0].rmsDb }) },
  { name: '定格帧全黑', expect: 'hold_ink', mutate: (d, ff) => blackPng(ff, join(d, 'build', 'beats', 'b2', 'hold.png')) },
  { name: '关键帧全黑', expect: 'keyframes', mutate: (d, ff) => blackPng(ff, join(d, 'frames', 'chapter-01.jpg')) },
  { name: '数字在 beat 里找不到', expect: 'facts', mutate: (d) => editJson(join(d, 'facts.json'), (f) => { f[0].value = '9999' }) },
  { name: '数字没有来源', expect: 'facts', mutate: (d) => editJson(join(d, 'facts.json'), (f) => { f[0].source = '' }) },
  { name: '数字引用了不存在的 beat', expect: 'facts', mutate: (d) => editJson(join(d, 'facts.json'), (f) => { f[0].beats = ['nope'] }) },
  { name: '缺 facts.json', expect: 'facts', mutate: (d) => rmSync(join(d, 'facts.json')) },
  { name: '缺 storyboard.json', expect: 'storyboard', mutate: (d) => rmSync(join(d, 'storyboard.json')) },
]

function editJson(path, fn) {
  const o = JSON.parse(readFileSync(path, 'utf8'))
  fn(o)
  writeFileSync(path, JSON.stringify(o, null, 1))
}

export async function selftest() {
  const ff = platform.ffmpeg()
  const fp = platform.ffprobe()
  if (!ff || !fp) return { goodOk: false, error: '缺编码/探测工具', cases: [], allCaught: false }
  const base = mkdtempSync(join(tmpdir(), 'tech-explainer-selftest-'))
  try {
    const good = join(base, 'good')
    fixtureGoodTree(good, ff, fp)
    const res = await runChecks(good, { encoder: ff, prober: fp })
    const cases = []
    for (const h of HOLES) {
      const dir = join(base, 'hole-' + cases.length)
      cpSync(good, dir, { recursive: true })
      h.mutate(dir, ff)
      const r = await runChecks(dir, { encoder: ff, prober: fp })
      const failing = r.rows.filter((x) => !x.ok).map((x) => x.id)
      cases.push({ name: h.name, expect: h.expect, caught: !r.pass && failing.includes(h.expect), failing })
    }
    return { goodOk: res.pass, goodFailing: res.rows.filter((x) => !x.ok), cases, allCaught: cases.every((c) => c.caught) }
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
}

async function cli() {
  const args = process.argv.slice(2)
  if (args.includes('--self-test')) {
    const r = await selftest()
    if (!r.goodOk) {
      console.log('好数据没有通过：')
      console.log((r.goodFailing || []).map((x) => `  ✘ ${x.id} ${x.name} —— ${x.detail}`).join('\n') || r.error || '')
      process.exit(1)
    }
    console.log(`好数据 PASS（${r.cases.length} 个凿洞逐个验证）`)
    for (const c of r.cases) console.log(`${c.caught ? '✔' : '✘'} ${c.name} → 期望抓 ${c.expect}，实际失败 [${c.failing.join(', ')}]`)
    console.log(r.allCaught ? `\n全部 ${r.cases.length} 个凿洞被抓` : '\n有凿洞未被抓')
    process.exit(r.allCaught ? 0 : 1)
  }
  const dir = args.find((a) => !a.startsWith('--'))
  if (!dir) {
    console.error('用法：check_video.mjs <outDir>  |  check_video.mjs --self-test')
    process.exit(2)
  }
  const res = await runChecks(dir)
  printReport(res)
  process.exit(res.pass ? 0 : 1)
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  cli().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1) })
}
