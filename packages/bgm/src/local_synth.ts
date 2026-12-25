// local_synth.ts — 本地合成 BGM 床（bgm-bed 的第三条出床线：无 key、无网络）
//
// 原住 series/phrase-series/make_bed.mjs，上收为 @feuille/bgm 的正式模块
// （通过 `feuille bgm gen --provider local --out <wav> --duration <s?> [--bpm 66] [--key 62]` 调用）。
// 音色口径：纯正弦前 3 次谐波（0.55^h 衰减）、分音 ≤660 Hz、无底鼓、
// 80 Hz 一阶高通 + 2600 Hz 两级一阶低通（k = 1 - exp(-2π·fc/fs)）、目标 RMS -26 dBFS。
// WAV 封装复用 @feuille/core dsp.writeWav。
import { dsp } from '@feuille/core'

export const LOCAL_RATE = 44100

const PROG = [
  { root: 0, chord: [0, 4, 7, 11] },  // Imaj7
  { root: -3, chord: [0, 3, 7, 10] }, // vi7
  { root: 5, chord: [0, 4, 7, 11] },  // IVmaj7
  { root: 7, chord: [0, 4, 7, 10] },  // V7
]
const PENTA = [0, 2, 4, 7, 9, 12]

const midiHz = (m: number): number => 440 * 2 ** ((m - 69) / 12)

export interface LocalSynthOptions {
  duration: number
  bpm?: number
  keyMidi?: number
}

/** 合成纯正弦垫子 + 五声轻旋律 PCM16 单声道缓冲（44.1 kHz）。 */
export function synthLocalPcm(opts: LocalSynthOptions): { pcm: Buffer; durationS: number; rmsDbfs: number; peak: number } {
  const duration = opts.duration
  const bpm = opts.bpm ?? 66
  const key = opts.keyMidi ?? 62 // D4
  const secPerBeat = 60 / bpm
  const total = Math.max(1, Math.ceil(duration * LOCAL_RATE))
  const buf = new Float64Array(total)

  const tone = (freq: number, t0: number, dur: number, amp: number, attack = 0.9, release = 1.6) => {
    const s0 = Math.max(0, Math.floor(t0 * LOCAL_RATE))
    const s1 = Math.min(total, Math.floor((t0 + dur + release) * LOCAL_RATE))
    const w = 2 * Math.PI * freq
    for (let n = s0; n < s1; n++) {
      const t = (n - s0) / LOCAL_RATE
      let env: number
      if (t < attack) env = t / attack
      else if (t < dur) env = 1
      else env = Math.max(0, 1 - (t - dur) / release)
      env *= env
      let v = 0
      for (let h = 1; h <= 3; h++) {
        if (freq * h > 660) break
        v += 0.55 ** (h - 1) * Math.sin(w * h * t)
      }
      buf[n]! += amp * env * v
    }
  }

  const bars = Math.ceil(duration / (secPerBeat * 4))
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * secPerBeat * 4
    if (t0 >= duration) break
    const c = PROG[bar % PROG.length]!
    for (const iv of c.chord) {
      tone(midiHz(key + c.root + iv - 12), t0, secPerBeat * 4 * 0.96, 0.075)
      tone(midiHz(key + c.root + iv), t0 + 0.05, secPerBeat * 4 * 0.9, 0.05)
    }
    const pick = PENTA[(bar * 3) % PENTA.length]!
    tone(midiHz(key + 12 + pick), t0 + secPerBeat * 0.5, secPerBeat * 1.6, 0.12, 0.35, 1.2)
    const pick2 = PENTA[(bar * 5 + 2) % PENTA.length]!
    tone(midiHz(key + 12 + pick2), t0 + secPerBeat * 2.4, secPerBeat * 1.2, 0.09, 0.35, 1.1)
  }

  // 80 Hz 一阶高通 + 2600 Hz 两级一阶低通
  const onePoleHP = (fc: number) => {
    const rc = 1 / (2 * Math.PI * fc)
    const a = rc / (rc + 1 / LOCAL_RATE)
    let prevX = 0
    let prevY = 0
    for (let n = 0; n < total; n++) {
      const x = buf[n]!
      const y = a * (prevY + x - prevX)
      prevX = x
      prevY = y
      buf[n] = y
    }
  }
  const onePoleLP = (fc: number) => {
    const k = 1 - Math.exp((-2 * Math.PI * fc) / LOCAL_RATE)
    let y = 0
    for (let n = 0; n < total; n++) {
      y += k * (buf[n]! - y)
      buf[n] = y
    }
  }
  onePoleHP(80)
  onePoleLP(2600)
  onePoleLP(2600)

  const fadeIn = Math.min(total, Math.floor(1.5 * LOCAL_RATE))
  const fadeOut = Math.min(total, Math.floor(3.0 * LOCAL_RATE))
  for (let n = 0; n < fadeIn; n++) buf[n]! *= n / fadeIn
  for (let n = 0; n < fadeOut; n++) buf[total - 1 - n]! *= n / fadeOut

  let sum = 0
  let peak = 0
  for (let n = 0; n < total; n++) {
    const v = buf[n]!
    sum += v * v
    peak = Math.max(peak, Math.abs(v))
  }
  const rms = Math.sqrt(sum / total)
  const targetRms = 10 ** (-26 / 20)
  const g = rms > 0 ? targetRms / rms : 1

  const pcm = Buffer.alloc(total * 2)
  for (let n = 0; n < total; n++) {
    const v = Math.max(-1, Math.min(1, buf[n]! * g))
    pcm.writeInt16LE(Math.round(v * 32767), n * 2)
  }
  return {
    pcm,
    durationS: total / LOCAL_RATE,
    rmsDbfs: 20 * Math.log10(Math.max(1e-9, rms * g)),
    peak: peak * g,
  }
}

/** 生成本地合成 WAV 落盘（使用 @feuille/core dsp.writeWav）。 */
export function writeLocalBed(outPath: string, opts: LocalSynthOptions): { durationS: number; rmsDbfs: number; peak: number } {
  const r = synthLocalPcm(opts)
  dsp.writeWav(outPath, r.pcm, { sampleRate: LOCAL_RATE, channels: 1, bitsPerSample: 16 })
  return { durationS: r.durationS, rmsDbfs: r.rmsDbfs, peak: r.peak }
}
