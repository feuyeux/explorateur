// series/_shared/media.mjs — 跨平台音视频探针与旁白实测（零硬编码 ffmpeg/ffprobe）。
// 全部经 @feuille/core platform + audio + grid 解析，取代 series/*/ 中散落的裸 ffprobe/ffmpeg 调用。
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { audio, platform, snapToGrid } from '../../packages/core/src/index.ts'

export function probeDuration(file) {
  return audio.probeDuration(file)
}

export function probeVideoMeta(file) {
  const j = audio.probeStreams(file)
  const st = (j.streams || []).find((s) => s.codec_type === 'video') || (j.streams || [])[0] || {}
  const [num, den] = String(st.r_frame_rate || '0/1').split('/')
  return {
    width: st.width ?? 0,
    height: st.height ?? 0,
    fps: den && Number(den) ? Number(num) / Number(den) : Number(num),
    frames: st.nb_frames ? Number(st.nb_frames) : null,
    duration_s: j.format?.duration ? +Number(j.format.duration).toFixed(2) : null,
  }
}

export function probeImageSize(file) {
  const m = probeVideoMeta(file)
  return [m.width, m.height]
}

export function meanVolumeDb(file, start, dur) {
  const ffmpeg = platform.requireTool(platform.ffmpeg(), 'ffmpeg')
  const r = spawnSync(ffmpeg, [
    '-hide_banner', '-nostats', '-i', file,
    '-ss', start.toFixed(3), '-t', dur.toFixed(3),
    '-af', 'volumedetect', '-f', 'null', '-',
  ], { encoding: 'utf8' })
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr ?? '')
  if (!m) throw new Error(`no mean_volume for ${file}\n${(r.stderr ?? '').slice(-600)}`)
  return parseFloat(m[1])
}

/** 成片前的两个前置量（时间线总长 + 真实语音窗功率加权 RMS）。 */
export function measureNarration(projectDir) {
  const cfg = JSON.parse(readFileSync(join(projectDir, 'video.json'), 'utf8'))
  const locales = cfg.locales
  const PREROLL = cfg.preroll, TAIL = cfg.tail, DONE = cfg.done, INTRO = cfg.intro, OUTRO = cfg.outro

  const rows = []
  let totalScene = 0
  for (const loc of locales) {
    const j = JSON.parse(readFileSync(join(projectDir, 'tts', `${loc}.json`), 'utf8'))
    const toks = j.tokens
    const mp3 = join(projectDir, 'tts', `${loc}.mp3`)
    const adur = probeDuration(mp3)
    const k = toks.length
    let scene = snapToGrid(PREROLL)
    for (let s = 0; s < k; s++) {
      const d = s < k - 1 ? toks[s + 1].start - toks[s].start : adur - toks[s].start + TAIL
      scene += snapToGrid(d)
    }
    scene += snapToGrid(DONE)
    totalScene += scene

    const wStart = toks[0].start
    const wEnd = toks[k - 1].end
    const wDur = Math.max(0.05, wEnd - wStart)
    rows.push({ loc, k, adur, scene, wStart, wEnd, rms: meanVolumeDb(mp3, wStart, wDur) })
  }

  let pSum = 0, nSum = 0
  for (const r of rows) {
    const w = r.wEnd - r.wStart
    pSum += w * Math.pow(10, r.rms / 10)
    nSum += w
  }
  const eqRms = 10 * Math.log10(pSum / nSum)
  const loudest = rows.reduce((a, b) => (b.rms > a.rms ? b : a))
  const quietest = rows.reduce((a, b) => (b.rms < a.rms ? b : a))
  const total = snapToGrid(INTRO) + totalScene + snapToGrid(OUTRO)

  return {
    scenes: rows.map((r) => ({ loc: r.loc, tokens: r.k, mp3_s: +r.adur.toFixed(3), rms_dbfs: r.rms, scene_s: +r.scene.toFixed(3) })),
    narration_rms_dbfs: +eqRms.toFixed(2),
    loudest: { loc: loudest.loc, rms_dbfs: loudest.rms },
    quietest: { loc: quietest.loc, rms_dbfs: quietest.rms },
    spread_db: +(loudest.rms - quietest.rms).toFixed(1),
    scene_sum_s: +totalScene.toFixed(2),
    video_total_s: +total.toFixed(2),
    bed_target_s: +total.toFixed(1),
  }
}
