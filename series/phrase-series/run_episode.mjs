// run_episode.mjs — 一集走完「源文件 → 海报/封面/成片 → 机检」的编排器
//
// 一集的完整链（每步都留痕迹，失败即停，绝不静默跳过）：
//   1 build_episode         expr.json → poster/cover/video 源 + voices + fonts
//   2 poster fetch-fonts    子集内嵌（离线可移植；网络只在这一步用）
//   3 poster assemble       ×3（海报 / 封面 / 视频页）
//   4 poster render         海报 1240×1754 @2x + 封面三变体（lc / pt / t34）
//   5 karaoke tts           voices.json → 逐语种 mp3 + 词级时间
//   6 配音词边界门           任一 token 时间未落到 = 当场判死（别等到合片崩）
//   7 karaoke build         状态帧 + 帧精确合片（每个画幅各一遍）
//   8 karaoke verify-sync   计算可知时刻抓帧 vs 状态帧像素差
//   9 karaoke scan-blank    全片白页扫描（唯一独立于状态帧的检查）
//  10 karaoke check-edges   帧边缘溢出门
//
// 跑法：node series/phrase-series/run_episode.mjs --project examples/frexpr --episode 1
//       [--formats landscape,portrait] [--skip-build] [--skip-video]
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const USINE = resolve(here, '..', '..')

/** 本脚本认的取值旗标。写成**字面量**而不是 `'--' + name`：旗标词表门禁
 * （packages/dsh-plugin/test/plugin-parity.test.ts）按字面量扫 skill 脚本，
 * 拼出来的旗标它看不见——SKILL.md 里真能传的参数会被判成幻觉旗标。 */
const FLAGS = { project: '--project', episode: '--episode', formats: '--formats' }

function arg(name, dflt) {
  const i = process.argv.indexOf(FLAGS[name] ?? '--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}
const PROJECT = resolve(arg('project', 'examples/frexpr'))
const EPISODE = Number(arg('episode', '1'))
const FORMATS = String(arg('formats', 'landscape,portrait')).split(',').map((s) => s.trim()).filter(Boolean)
const SKIP_BUILD = process.argv.includes('--skip-build')
const SKIP_VIDEO = process.argv.includes('--skip-video')
const EP = 'ep' + String(EPISODE).padStart(2, '0')
const OUT = join(PROJECT, EP)

// 本机沙箱把 $HOME 挂只读，Chromium 的 headless 默认要在 $HOME 下建
// user-data-dir，于是所有渲染都以「Failed to create a unique user data
// directory for headless」失败。把 HOME 指到项目内可写目录即可（不加
// --user-data-dir：AGENTS.md 记着 macOS+Edge 带它会永不退出）。
const HOME_DIR = join(PROJECT, '.home')
mkdirSync(HOME_DIR, { recursive: true })

function run(cmd, argv, { allowFail = false } = {}) {
  const r = spawnSync(cmd, argv, {
    cwd: OUT,
    stdio: 'inherit',
    env: { ...process.env, HOME: HOME_DIR },
  })
  if (r.status !== 0 && !allowFail) {
    console.error(`\n✖ 失败：${cmd} ${argv.join(' ')}（退出码 ${r.status}）`)
    process.exit(r.status ?? 1)
  }
  return r.status ?? 0
}
// 用 npx tsx 而不是 process.execPath：本机 process.execPath 是 DSH 宿主的 Electron
// 二进制，跑本地逻辑没问题，但它的 fetch 出网失败（`TypeError: fetch failed`）——
// 取字体子集那一步必须在普通 Node 下跑，否则「装得下但拉不到字体」。
const feuille = (...a) => run('npx', ['--yes', 'tsx', join(USINE, 'packages/cli/src/main.ts'), ...a])

// ---------------------------------------------------------------- 1 源文件
if (!SKIP_BUILD) {
  console.log('\n── 1/10 build_episode')
  const r = spawnSync('npx', ['--yes', 'tsx', join(here, 'build_episode.mjs'),
    '--project', PROJECT, '--episode', String(EPISODE), '--out', OUT], { stdio: 'inherit', env: { ...process.env, HOME: HOME_DIR } })
  if (r.status !== 0) process.exit(r.status ?? 1)
}
mkdirSync(OUT, { recursive: true })

// ---------------------------------------------------------------- 2–4 海报与封面
console.log('\n── 2/10 poster fetch-fonts')
feuille('poster', 'fetch-fonts', 'fonts.json')

console.log('\n── 3/10 poster assemble ×3')
feuille('poster', 'assemble', 'poster_src.html', 'index.html')
feuille('poster', 'assemble', 'cover_src.html', 'cover.html')
feuille('poster', 'assemble', 'video_src.html', 'video.html')

console.log('\n── 4/10 poster render（海报 + 封面三变体）')
rmSync(join(OUT, 'poster.png'), { force: true })
feuille('poster', 'render', 'index.html', 'poster.png', '1240', '1754', '2')
for (const [name, q, w, h] of [
  ['cover_landscape.png', '', '1920', '1080'],
  ['cover_portrait.png', '?fmt=P', '1080', '1920'],
  ['cover_t34.png', '?fmt=T', '1080', '1440'],
]) {
  rmSync(join(OUT, name), { force: true })
  feuille('poster', 'render', 'cover.html' + q, name, w, h, '2')
}

// 封面尺寸是平台契约：t34 必须 1080×1440（3:4），否则信息流裁切会切掉标题
const coverSizes = [['cover_landscape.png', 1920, 1080], ['cover_portrait.png', 1080, 1920], ['cover_t34.png', 1080, 1440]]
for (const [name, w, h] of coverSizes) {
  const dim = ffprobeSize(join(OUT, name))
  if (dim[0] !== w * 2 || dim[1] !== h * 2) {
    console.error(`✖ ${name} 尺寸 ${dim.join('×')} ≠ 期望 ${w * 2}×${h * 2}（@2x）`)
    process.exit(1)
  }
}

if (SKIP_VIDEO) { console.log('\n（--skip-video：到此为止）'); process.exit(0) }

// ---------------------------------------------------------------- 5–6 配音
console.log('\n── 5/10 karaoke tts')
feuille('karaoke', 'tts', 'voices.json', 'tts')

console.log('\n── 6/10 配音词边界门（null token = 当场判死）')
{
  const voices = JSON.parse(readFileSync(join(OUT, 'voices.json'), 'utf8'))
  let bad = 0
  for (const lang of voices.langs) {
    const p = join(OUT, 'tts', `${lang.locale}.json`)
    if (!existsSync(p)) { console.error(`✖ 缺 ${p}`); bad++; continue }
    const d = JSON.parse(readFileSync(p, 'utf8'))
    const nulls = d.tokens.filter((t) => t.start === null || t.end === null)
    if (nulls.length) {
      console.error(`✖ ${lang.locale}：${nulls.length}/${d.tokens.length} 个 token 没有词边界（${nulls.map((t) => t.text).join(' ')}）`)
      console.error('  多半是配音文本里混进了该音色不覆盖的脚本，或尾随标点吃掉了最后一个边界——见 karaoke references/av-sync.md §1a/§1b')
      bad++
    }
    // 音频长度必须盖住最后一个 token：内容寻址的 TTS 缓存曾返回过一个 1.68s 的
    // 截断 mp3（而 tokens json 里最后一个 token 在 7.56s）——合片照样能跑完，
    // 只有 verify-sync 在最后一幕会露馅。这条门把它挡在 7 分钟的合片之前。
    const last = d.tokens.filter((t) => t.end !== null).reduce((a, t) => Math.max(a, t.end), 0)
    const mp3 = join(OUT, 'tts', `${lang.locale}.mp3`)
    if (existsSync(mp3)) {
      const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3], { encoding: 'utf8' })
      const dur = Number(r.stdout.trim())
      if (Number.isFinite(dur) && dur + 0.05 < last) {
        console.error(`✖ ${lang.locale}：音频 ${dur.toFixed(2)}s 短于最后一个 token 的结束时间 ${last.toFixed(2)}s——缓存里是截断的 mp3，删掉 tts/${lang.locale}.* 重跑`)
        bad++
      }
    }
    // 单调性：token 起点必须随播放顺序不减（回退 = 时间轴错位）
    let prev = -1
    for (const t of d.tokens) {
      if (t.start !== null && t.start < prev - 1e-6) { console.error(`✖ ${lang.locale}：token 起点回退（${t.text}）`); bad++; break }
      if (t.start !== null) prev = t.start
    }
  }
  if (bad) process.exit(1)
  console.log(`  ${voices.langs.length} 个语种的 token 时间全部落位`)
}

// 配音就绪、还没合片时停一下：床的 gain 要拿**实测旁白电平**反推，
// 而这个电平只有 TTS 出来才量得准（成片里旁白恒在同一电平，先合片再量等于多渲一遍）。
if (process.argv.includes('--stop-after-tts')) {
  console.log('\n（--stop-after-tts：配音已就绪，接下来量旁白电平 → 出床 → 再跑全链）')
  process.exit(0)
}

// ---------------------------------------------------------------- 7 合片
// BGM：床与 gain 由 bgm-bed 判据给出（床文件 + 边车 json 都在项目里），
// 这里只做「有床就把这一段写进 video.json」——混音压法归 karaoke-video 的 amix。
const BED = join(OUT, 'bgm_raw.wav')
const BED_SIDE = BED + '.json'
let bgm = null
if (existsSync(BED) && existsSync(BED_SIDE)) {
  const side = JSON.parse(readFileSync(BED_SIDE, 'utf8'))
  if (typeof side.suggested_gain === 'number') {
    bgm = { file: 'bgm_raw.wav', gain: side.suggested_gain, fade_in: 1.5, fade_out: 3.0 }
    console.log(`  床位：gain ${side.suggested_gain}（${side.gain_basis ?? '边车无 gain_basis'}）`)
  } else {
    console.error('✖ bgm 边车没有 suggested_gain——先跑 `feuille bgm gen --recheck`')
    process.exit(1)
  }
}

const CFG = {
  src: 'video_src.html',
  fonts_css: 'fonts.css',
  tts_dir: 'tts',
  locales: ['zh-CN', 'en-US', 'de-DE', 'fr-FR', 'es-ES', 'ru-RU', 'el-GR', 'hi-IN', 'ar-SA', 'he-IL', 'ja-JP', 'ko-KR'],
  preroll: 0.8,
  tail: 0.8,
  done: 0.5,
  intro: 2.4,
  outro: 2.8,
  intro_image: 'cover_landscape.png',
  desk: '0xe8e2d4',
  bgm,
  formats: [
    { name: 'landscape', w: 1920, h: 1080, frames: 'frames', output: `frexpr-${EP}-landscape.mp4`, fmt: null,
      poster_filter: 'scale=1920:1080', intro_image: 'cover_landscape.png', outro_image: 'cover_landscape.png' },
    { name: 'portrait', w: 1080, h: 1920, frames: 'frames_v', output: `frexpr-${EP}-portrait.mp4`, fmt: 'v',
      poster_filter: 'scale=1080:1920', intro_image: 'cover_portrait.png', outro_image: 'cover_portrait.png' },
  ],
}
writeFileSync(join(OUT, 'video.json'), JSON.stringify(CFG, null, 1) + '\n', 'utf8')

for (const fmt of FORMATS) {
  const f = CFG.formats.find((x) => x.name === fmt)
  if (!f) { console.error(`✖ 未知画幅 ${fmt}`); process.exit(2) }

  console.log(`\n── 7/10 karaoke build（${fmt}）`)
  feuille('karaoke', 'build', 'video.json', '--only', fmt)

  console.log(`\n── 8/10 verify-sync（${fmt}）`)
  feuille('karaoke', 'verify-sync', '--video', f.output, '--frames', f.frames,
    '--tts', 'tts', '--locales', CFG.locales.join(','),
    '--preroll', String(CFG.preroll), '--done', String(CFG.done), '--intro', String(CFG.intro))

  console.log(`\n── 9/10 scan-blank（${fmt}）`)
  feuille('karaoke', 'scan-blank', f.output)

  console.log(`\n── 10/10 check-edges（${fmt}）`)
  feuille('karaoke', 'check-edges', f.frames, '--skip', 'intro.png,outro.png')
}

function ffprobeSize(p) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', p], { encoding: 'utf8' })
  if (r.status !== 0) return [0, 0]
  const [w, h] = r.stdout.trim().split(',').map(Number)
  return [w, h]
}

console.log(`\n✔ ep${EPISODE} 全链通过：海报 + 封面 ×3 + ${FORMATS.join(' / ')} 成片 + 四道机检`)
