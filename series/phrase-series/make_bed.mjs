// make_bed.mjs — 本地合成 BGM 床（bgm-bed 的第三条出床线：无 key、无网络）
//
// 为什么要有它：Lyria 那条线要 GEMINI_API_KEY，且**额度耗尽是「静默成功」**
// （退出码 0、文件不写）。本仓库的 skills/bgm-bed 文档把 local 这条线写成
// 「整链实测过」，但仓库里没有对应实现——这条线一直是断的。本文件补上它，
// 判据口径一个字不另写：频段/响度/床位反推全部交给 `feuille bgm gen --recheck`
// （@feuille/bgm 的唯一实现）。
//
// 音色口径照 bgm-bed SKILL.md §合成床的音色口径：
//   - 谐波用**纯正弦叠加**（前 3 次，逐次 0.55^h 衰减），不用裸锯齿
//     （锯齿的无限谐波越过 Nyquist 折返 → 金属味噪点＝「刺耳」的根因）；
//   - 旋律分音压到 ≤660 Hz；**没有底鼓**（与旁白争注意力）；
//   - 80 Hz 一阶高通 + 2600 Hz 两级一阶低通；
//   - 单极点系数必须是 k = 1 − exp(−2π·fc/fs)（写成 1 − 2π·fc/fs 会把截止
//     压到 ~670 Hz，整条床只剩闷响）。
//
// 跑法：node series/phrase-series/make_bed.mjs --out examples/frexpr/ep01/bgm_raw.wav --duration 122
import { writeFileSync } from 'node:fs'

const RATE = 44100

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}
const OUT = arg('out')
const DURATION = Number(arg('duration', '62'))
const BPM = Number(arg('bpm', '66'))
const KEY = Number(arg('key', '62')) // MIDI：62 = D4
if (!OUT) { console.error('usage: make_bed.mjs --out <wav> --duration <秒> [--bpm 66] [--key 62]'); process.exit(2) }

// ---------------------------------------------------------------- 乐句
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12)
// 温暖的四和弦循环：Imaj7 – vi7 – IVmaj7 – V7（大调、无小调叹息）
const PROG = [
  { root: 0, chord: [0, 4, 7, 11] }, // Imaj7
  { root: -3, chord: [0, 3, 7, 10] }, // vi7
  { root: 5, chord: [0, 4, 7, 11] }, // IVmaj7
  { root: 7, chord: [0, 4, 7, 10] }, // V7
]
const PENTA = [0, 2, 4, 7, 9, 12] // 大调五声，旋律不越界

const secPerBeat = 60 / BPM
const total = Math.ceil(DURATION * RATE)
const buf = new Float64Array(total)

/** 正弦叠加音：前 3 次谐波，0.55^h 衰减；ADSR 只留缓慢起落（垫子，不要打击感）。 */
function tone(freq, t0, dur, amp, attack = 0.9, release = 1.6) {
  const s0 = Math.max(0, Math.floor(t0 * RATE))
  const s1 = Math.min(total, Math.floor((t0 + dur + release) * RATE))
  const w = 2 * Math.PI * freq
  for (let n = s0; n < s1; n++) {
    const t = (n - s0) / RATE
    let env
    if (t < attack) env = t / attack
    else if (t < dur) env = 1
    else env = Math.max(0, 1 - (t - dur) / release)
    env *= env // 更柔的起落
    let v = 0
    for (let h = 1; h <= 3; h++) {
      const f = freq * h
      if (f > 660) break // 分音压到 ≤660 Hz（人耳 1–3 kHz 段留给旁白）
      v += 0.55 ** (h - 1) * Math.sin(w * h * t)
    }
    buf[n] += amp * env * v
  }
}

const bars = Math.ceil(DURATION / (secPerBeat * 4))
for (let bar = 0; bar < bars; bar++) {
  const t0 = bar * secPerBeat * 4
  if (t0 >= DURATION) break
  const c = PROG[bar % PROG.length]
  // 垫子和弦：低八度 + 本位，音量很轻（床位还要再压 22 dB）
  for (const iv of c.chord) {
    tone(midiHz(KEY + c.root + iv - 12), t0, secPerBeat * 4 * 0.96, 0.075)
    tone(midiHz(KEY + c.root + iv), t0 + 0.05, secPerBeat * 4 * 0.9, 0.05)
  }
  // 旋律：每小节 2 个音，落在五声音阶上，间隔长、起伏小
  const pick = PENTA[(bar * 3) % PENTA.length]
  tone(midiHz(KEY + 12 + pick), t0 + secPerBeat * 0.5, secPerBeat * 1.6, 0.12, 0.35, 1.2)
  const pick2 = PENTA[(bar * 5 + 2) % PENTA.length]
  tone(midiHz(KEY + 12 + pick2), t0 + secPerBeat * 2.4, secPerBeat * 1.2, 0.09, 0.35, 1.1)
}

// ---------------------------------------------------------------- 滤波
function onePoleLP(fc) {
  const k = 1 - Math.exp((-2 * Math.PI * fc) / RATE) // ⚠️ 不是 1 − 2π·fc/fs
  let y = 0
  for (let n = 0; n < total; n++) { y += k * (buf[n] - y); buf[n] = y }
}
function onePoleHP(fc) {
  const rc = 1 / (2 * Math.PI * fc)
  const a = rc / (rc + 1 / RATE)
  let prevX = 0
  let prevY = 0
  for (let n = 0; n < total; n++) {
    const x = buf[n]
    const y = a * (prevY + x - prevX)
    prevX = x
    prevY = y
    buf[n] = y
  }
}
onePoleHP(80)
onePoleLP(2600)
onePoleLP(2600)

// ---------------------------------------------------------------- 收尾：淡入淡出 + 定 RMS
const fadeIn = Math.floor(1.5 * RATE)
const fadeOut = Math.floor(3.0 * RATE)
for (let n = 0; n < fadeIn; n++) buf[n] *= n / fadeIn
for (let n = 0; n < fadeOut; n++) buf[total - 1 - n] *= n / fadeOut

let sum = 0
let peak = 0
for (let n = 0; n < total; n++) { sum += buf[n] * buf[n]; peak = Math.max(peak, Math.abs(buf[n])) }
const rms = Math.sqrt(sum / total)
const TARGET_RMS = 10 ** (-26 / 20)
const g = rms > 0 ? TARGET_RMS / rms : 1
for (let n = 0; n < total; n++) buf[n] *= g

// ---------------------------------------------------------------- 写 WAV（PCM16 单声道）
const bytes = Buffer.alloc(44 + total * 2)
bytes.write('RIFF', 0)
bytes.writeUInt32LE(36 + total * 2, 4)
bytes.write('WAVE', 8)
bytes.write('fmt ', 12)
bytes.writeUInt32LE(16, 16)
bytes.writeUInt16LE(1, 20)
bytes.writeUInt16LE(1, 22)
bytes.writeUInt32LE(RATE, 24)
bytes.writeUInt32LE(RATE * 2, 28)
bytes.writeUInt16LE(2, 32)
bytes.writeUInt16LE(16, 34)
bytes.write('data', 36)
bytes.writeUInt32LE(total * 2, 40)
for (let n = 0; n < total; n++) {
  const v = Math.max(-1, Math.min(1, buf[n]))
  bytes.writeInt16LE(Math.round(v * 32767), 44 + n * 2)
}
writeFileSync(OUT, bytes)

// ---------------------------------------------------------------- 边车（供 `feuille bgm gen --recheck` 复算判据）
writeFileSync(OUT + '.json', JSON.stringify({
  provider: 'local-synth',
  model: 'local-synth',
  bpm_requested: BPM,
  duration_target_s: DURATION,
  prompts: [`warm sine pad, ${BPM} bpm, key D major, no percussion, no vocals`],
  format: { rate: RATE, channels: 1, bit_depth: 16 },
  preset: 'pad+motive/4-chord',
  note: '本地合成线：判据由 feuille bgm gen --recheck 复算（频段/拍速/床长/gain 同一口径）',
}, null, 2) + '\n', 'utf8')

console.log(`✔ ${OUT}  ${(total / RATE).toFixed(1)}s  ${BPM} bpm  RMS ${(20 * Math.log10(Math.max(1e-9, rms * g))).toFixed(1)} dBFS（写后峰值 ${(peak * g).toFixed(3)}）`)
