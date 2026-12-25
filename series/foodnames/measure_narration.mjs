// measure_narration.mjs — 薄封装：核心实测已上收至 series/_shared/media.mjs（零硬编码 ffmpeg/ffprobe）
import { measureNarration } from '../_shared/media.mjs'

const P = process.argv[2]
if (!P) { console.error('usage: pnpm exec tsx series/foodnames/measure_narration.mjs <project-dir>'); process.exit(2) }

const out = measureNarration(P)
if (process.argv.includes('--pretty')) {
  for (const r of out.scenes) {
    console.log(`${r.loc.padEnd(6)} tok=${String(r.tokens).padStart(2)}  mp3=${r.mp3_s.toFixed(2)}s  rms=${r.rms_dbfs.toFixed(1)} dBFS  scene=${r.scene_s.toFixed(2)}s`)
  }
  console.log(`----\nnarration rms (energy-weighted) = ${out.narration_rms_dbfs} dBFS`)
  console.log(`loudest=${out.loudest.loc} ${out.loudest.rms_dbfs}  quietest=${out.quietest.loc} ${out.quietest.rms_dbfs}  spread=${out.spread_db} dB`)
  console.log(`scene sum=${out.scene_sum_s}s  video total=${out.video_total_s}s  bed target=${out.bed_target_s}s`)
} else {
  console.log(JSON.stringify(out))
}
