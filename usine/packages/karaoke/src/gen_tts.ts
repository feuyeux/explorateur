// gen_tts.ts — 词级卡拉OK时间线的 TTS 生成（karaoke-video/scripts/gen_tts.py 的 TS 归流）。
//
// voices.json: {"tts_dir": "tts", "langs": [{locale, voice, text, tokens, persona, latin, gender, rate?, pitch?}, …]}
//   - `text`   — 精确的 TTS 输入短语（允许空格）
//   - `tokens` — 显示 token，是 `text` 的**连续字符区间**（token 间的空格不参与匹配）
//   - `rate`/`pitch` — 可选的人设声线基线（如 "-12%" / "-4Hz"），缺省 = 原版 +0%/+0%
//
// 每语种产出：
//   <tts_dir>/<locale>.mp3    语音（24 kHz 单声道 mp3）
//   <tts_dir>/<locale>.json   词边界 + 显示 token 时间（秒）
//
// 卡拉OK语义：edge-tts 的 WordBoundary 事件可能横跨多个显示 token
// （zh「一本」盖住 一+本）。边界时长按字符位置**按比例切分**，每个 token
// 得到自己的 start/end，高亮可以逐字切换。
//
// 归流决定：edge-tts 协议（握手/令牌/403 偏斜重试）消费 @feuille/core tts
// 的唯一实现——这里直接吃裸 `stream()`（音频块 + WordBoundary 事件），
// **不带** synthOnce 的无词兜底（原版 gen_tts.py 也没有：某语种真没有
// 词边界事件时 words 为空、token 时间为 null，与 Python 行为一致）。
// 原版没有缓存（poetry/publishing 侧的平行缓存是另一族，不在 karaoke），
// 照原样不引入。
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { FeuilleError, platform, stream, voiceParams } from '@feuille/core'

/** Python len()/下标按码点计——用码点数组镜像。 */
type Word = { w: string; t: number; d: number }
export type TokenTiming = { text: string; start: number | null; end: number | null }

/** 片段应收在哪儿：最后一个 token 的 end + pad（默认 80 ms）。
 *
 * 为什么要有这一步：edge-tts 每个片段的尾巴上带 0.6–0.9 s 静音（实测 12 语种
 * 单词均如此），而 build_video 在音频结束后还要接 tail/done —— 于是一个 1 秒的
 * 词后面挂 2 秒静音，听感是「忽隐忽现、节奏拖」，整支片也被拉长 30%。
 * 没有任何 token end（词边界缺失）时返回 null：宁可不裁，也不猜。
 */
export function trimPoint(tokens: readonly TokenTiming[], pad = 0.08): number | null {
  let last: number | null = null
  for (const t of tokens) {
    if (t.end !== null && (last === null || t.end > last)) last = t.end
  }
  return last === null ? null : last + pad
}

/** 归一化增益：把片段拉到 targetDb，夹在 ±12 dB。
 *
 * 12 个声线本身的电平能差到 7 dB（实测 ja −18.5 / es −25.5），不拉平就是
 * 逐镜忽大忽小。夹在 ±12 dB 是为了不把本来正常的片段推去削顶或听不见。
 */
export function levelGain(meanDb: number, targetDb: number): number {
  const g = targetDb - meanDb
  return Math.max(-12, Math.min(12, Math.round(g * 10) / 10))
}

/** 把（可能横跨多个 token 的）词边界映射到显示 token 上。
 *
 * 累积 token 流的非空格字符；每个边界盖住 len(word) 个字符。某 token 的
 * start = 边界 start + 该边界内已消费字符的按比例偏移；end = 边界 end。 */
export function tokenTimings(tokens: readonly string[], words: readonly Word[]): TokenTiming[] {
  const stream = [...tokens.join('')]
  const spans: Array<[number, number, number]> = [] // [start_char, end_char, token_idx) 流坐标
  let pos = 0
  for (let i = 0; i < tokens.length; i++) {
    const t = [...tokens[i]!]
    spans.push([pos, pos + t.length, i])
    pos += t.length
  }
  // tokens 必须是输入的连续字符区间（Python assert 同款：违反直接炸）
  if (pos !== stream.length) {
    throw new Error('tokens must be consecutive char ranges of the input')
  }

  const tokStart: Array<number | null> = new Array(tokens.length).fill(null)
  const tokEnd: Array<number | null> = new Array(tokens.length).fill(null)
  let cpos = 0
  for (const w of words) {
    const wl = Math.max(1, [...w['w']].length)
    while (cpos < stream.length && stream[cpos] === ' ') cpos++
    let cov = wl
    const touched: number[] = []
    while (cov > 0 && cpos < stream.length) {
      if (stream[cpos] === ' ') {
        cpos++
        continue
      }
      const hit = spans.find(([a, b]) => a! <= cpos && cpos < b!)
      // 命中不了 = words 覆盖的字符超出 token 流（边界词与显示 token 错位）；
      // Python next() 在这里 StopIteration 炸掉——同款直接炸。
      if (!hit) throw new Error('word boundary falls outside the token stream')
      const [a, b, idx] = hit as [number, number, number]
      const take = Math.min(cov, b - cpos)
      const into = wl - cov // 该边界已消费的字符数
      if (tokStart[idx] === null) {
        tokStart[idx] = w['t'] + w['d'] * (into / wl)
      }
      touched.push(idx)
      cov -= take
      cpos += take
    }
    for (const idx of touched) tokEnd[idx] = w['t'] + w['d']
  }

  return tokens.map((t, i) => ({ text: t, start: tokStart[i] ?? null, end: tokEnd[i] ?? null }))
}

/** ffmpeg 跑一条命令，返回 stderr（volumedetect 的量都写在 stderr 上）。 */
function ffmpegRun(args: string[]): string {
  const bin = platform.requireTool(platform.ffmpeg(), 'ffmpeg')
  const r = spawnSync(bin, args, { encoding: 'utf8' })
  if (r.error) throw new FeuilleError(`ffmpeg 失败：${r.error.message}`)
  if (r.status !== 0) {
    throw new FeuilleError(`ffmpeg 退出码 ${r.status}\n${(r.stderr ?? '').slice(-1500)}`)
  }
  return r.stderr ?? ''
}

/** 片段的 mean_volume（dBFS）；解析不出返回 null。 */
export function parseMeanVolume(stderr: string): number | null {
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(stderr)
  return m ? Number(m[1]) : null
}

/** 声轨善后：裁尾 + 定电平，就地覆盖 mp3。
 *
 * 只做两件对时间轴无害的事：**砍掉尾巴**（token end 之后的静音）与**整体定增益**
 * （不做压缩/限幅，动态一点不动）。token 的时间戳因此仍然成立。
 */
function polish(file: string, cut: number | null, targetDb: number, doTrim: boolean, doLevel: boolean): {
  cut: number | null
  meanDb: number | null
  gainDb: number
} {
  if (!doTrim && !doLevel) return { cut: null, meanDb: null, gainDb: 0 }
  const tmp = `${file}.polish.wav`
  const trimArgs = doTrim && cut !== null ? ['-t', cut.toFixed(3)] : []
  ffmpegRun(['-y', '-v', 'error', '-i', file, ...trimArgs, '-ar', '24000', '-ac', '1', tmp])
  const meanDb = doLevel ? parseMeanVolume(ffmpegRun(['-hide_banner', '-nostats', '-i', tmp, '-af', 'volumedetect', '-f', 'null', '-'])) : null
  const gainDb = meanDb === null ? 0 : levelGain(meanDb, targetDb)
  const af = gainDb === 0 ? [] : ['-af', `volume=${gainDb}dB`]
  ffmpegRun(['-y', '-v', 'error', '-i', tmp, ...af, '-c:a', 'libmp3lame', '-b:a', '128k',
    '-ar', '24000', '-ac', '1', file])
  unlinkSync(tmp)
  return { cut: doTrim ? cut : null, meanDb, gainDb }
}

async function gen(
  outDir: string,
  lang: Record<string, unknown>,
  opts: { trim: boolean; level: boolean; targetDb: number },
): Promise<{ data: Record<string, unknown>; polish: { cut: number | null; meanDb: number | null; gainDb: number } }> {
  // rate / pitch：voices.json **显式带这两项**时走 core 的 voiceParams（夹安全域，
  // 与 scene_audio 同口径）——说书人这类人设的声线基线（-12% / -4Hz）要能带进来，
  // 否则「人设 voice 段」形同虚设。
  // 不带时**原样保留** '+0%' / '+0%'：那是 Python 版 edge_tts.Communicate 的缺省
  // 口径，已被既有成片逐字节消费——不能顺手「修正」成 '+0Hz'（会换一种请求，
  // 输出跟着变）。缺省路径的字节级不变是刻意留的。
  const voiced = lang['rate'] !== undefined || lang['pitch'] !== undefined
  const [rate, pitch] = voiced
    ? voiceParams((lang['rate'] ?? '+0%') as string, (lang['pitch'] ?? '+0Hz') as string)
    : ['+0%', '+0%']
  const req = {
    text: lang['text'] as string,
    voice: lang['voice'] as string,
    rate,
    pitch,
  }
  const chunks: Uint8Array[] = []
  const words: Word[] = []
  for await (const chunk of stream(req)) {
    if (chunk.type === 'audio') {
      chunks.push(chunk.data)
    } else if (chunk.type === 'WordBoundary') {
      words.push({ w: chunk.text, t: chunk.offset / 1e7, d: chunk.duration / 1e7 })
    }
  }
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const mp3 = new Uint8Array(total)
  let o = 0
  for (const c of chunks) {
    mp3.set(c, o)
    o += c.length
  }
  writeFileSync(join(outDir, `${lang['locale']}.mp3`), mp3)

  const tk = tokenTimings(lang['tokens'] as string[], words)
  const polishInfo = polish(join(outDir, `${lang['locale']}.mp3`), trimPoint(tk),
    opts.targetDb, opts.trim, opts.level)
  // 键序 = Python dict 插入序（JSON 落盘逐键对齐）
  const data: Record<string, unknown> = {
    locale: lang['locale'],
    persona: lang['persona'] ?? null,
    latin: lang['latin'] ?? null,
    gender: lang['gender'] ?? null,
    text: lang['text'],
    words,
    tokens: tk,
  }
  writeFileSync(join(outDir, `${lang['locale']}.json`),
    JSON.stringify(data, null, 1), 'utf8')
  return { data, polish: polishInfo }
}

/** `python .2f`：null 会当场 TypeError（Python f'{None:.2f}' 同款炸法）。 */
function fmt2(v: number | null): string {
  return (v as number).toFixed(2)
}

/** CLI 入口：`feuille karaoke tts <voices.json> [tts_out_dir] [--no-trim] [--no-level] [--target-mean-db N]`。
 * 位置参数沿用原版 sys.argv[1]/[2] 的次序；旗标只作可选旋钮。
 * 缺 cfg 在 Python 是 IndexError 裸炸，这里按叶子统一口径报 usage + 2。 */
export async function main(argv: string[]): Promise<number> {
  const positional: string[] = []
  let trim = true
  let level = true
  let targetDb = -20
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--no-trim') { trim = false; continue }
    if (a === '--no-level') { level = false; continue }
    if (a === '--target-mean-db') {
      const v = argv[++i]
      if (v === undefined || !Number.isFinite(Number(v))) {
        console.error('usage: feuille karaoke tts <voices.json> [tts_out_dir] [--no-trim] [--no-level] [--target-mean-db N]')
        return 2
      }
      targetDb = Number(v)
      continue
    }
    if (a.startsWith('--')) {
      console.error(`未知旗标：${a}`)
      return 2
    }
    positional.push(a)
  }
  if (positional.length < 1) {
    console.error('usage: feuille karaoke tts <voices.json> [tts_out_dir] [--no-trim] [--no-level] [--target-mean-db N]')
    return 2
  }
  const cfg = JSON.parse(readFileSync(positional[0]!, 'utf8')) as Record<string, unknown>
  const outDir = positional[1] ?? (cfg['tts_dir'] as string | undefined) ?? 'tts'
  mkdirSync(outDir, { recursive: true })
  for (const lang of cfg['langs'] as Array<Record<string, unknown>>) {
    const { data, polish } = await gen(outDir, lang, { trim, level, targetDb })
    const toks = (data['tokens'] as TokenTiming[])
      .map((t) => `${t['text']} ${fmt2(t['start'])}-${fmt2(t['end'])}`)
      .join(' | ')
    const tail = polish.cut === null
      ? ''
      : ` | 裁到 ${fmt2(polish.cut)}s 电平 ${fmt2(polish.meanDb)}dB → ${polish.gainDb >= 0 ? '+' : ''}${polish.gainDb}dB`
    console.log(`${lang['locale']}: ${toks}${tail}`)
  }
  return 0
}

