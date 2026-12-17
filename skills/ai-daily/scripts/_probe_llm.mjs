// _probe_llm.mjs —— 网关诊断：量一个模型 slug 跑批量改写要多久、烧多少 token
//
//   node skills/ai-daily/scripts/_probe_llm.mjs [--model fuyao-coding] [--items 12] [--max-tokens 6800]
//
// **它为什么存在**：改写层的默认模型是拍脑袋定的，还是量出来的？
// 2026-12-01 实测同一批 12 条改写：
//
//   slug            实际模型              耗时    输出 token 里思维链占比
//   fuyao-work     glm-5.3-NVFP4         165s    2841 / 3277（约 87%）
//   fuyao-coding   deepseek-v4.1-flash     4s    —
//   fuyao-data     （网关 404）           —      —
//
// 差 40 倍：work 那个模型把 87% 的输出预算花在思维链上，整轮日报跑不完。
// **默认模型因此定为 `fuyao-coding`**（见 curate.mjs 的 gatewayConfig）。
//
// **为什么要留成脚本而不是写进文档**：网关换模型、改版本、改配额之后，
// 这三个数会变。文档里的数字会过期，脚本随时能重测。
//
// ⚠️ 名字带 `_` 前缀 = **不是流水线的一环**（约定同 series/foodnames）：
// 出报不依赖它，跑它也不产生任何产物。
import { loadEnv } from './curate.mjs'

const env = loadEnv()
const base = env.LLM_FUYAO_BASE_URL?.replace(/\/+$/, '')
const key = env.LLM_FUYAO_API_KEY

function arg(name, dflt) {
  const i = process.argv.indexOf('--' + name)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt
}

const MODEL = arg('model', 'fuyao-coding')
const N = Number(arg('items', '12'))
const MAX_TOKENS = Number(arg('max-tokens', '6800'))
const TIMEOUT_MS = Number(arg('timeout', '300000'))

if (!base || !key) {
  console.error('[probe] 缺少凭据：仓库根 .env 里要有 LLM_FUYAO_BASE_URL / LLM_FUYAO_API_KEY')
  process.exit(2)
}

const items = Array.from({ length: N }, (_, i) => ({
  n: i + 1,
  title: `Anthropic publishes ${i + 1}th lattice cryptography paper on post quantum security`,
  detail: 'The researchers formalised module lattice attacks in Lean and released proofs. '.repeat(4),
}))

const prompt = [
  '你是一名中文科技媒体编辑。把下面每条英文新闻改写成中文条目。',
  '严格规则：',
  '1. 只做翻译与压缩，不得补充原文没有的事实、数字、机构名或结论。',
  '2. 输出里的任何数字必须在 title 或 detail 中原样出现。',
  '3. zhTitle ≤ 26 个汉字，概括要点，不要加书名号。',
  '4. summary 一句话，≤ 60 个汉字，补充标题没说的信息。',
  '5. 只输出 JSON 数组，不要任何解释文字。',
  '输入：',
  JSON.stringify(items),
  '输出格式：',
  JSON.stringify([{ n: 1, zhTitle: '中文标题', summary: '一句话摘要' }]),
].join('\n')

const sw = Date.now()
const ac = new AbortController()
const timer = setTimeout(() => ac.abort(), TIMEOUT_MS)
try {
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    signal: ac.signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: '你只输出 JSON 数组。' },
        { role: 'user', content: prompt },
      ],
      max_tokens: MAX_TOKENS,
      temperature: 0.2,
    }),
  })
  if (!res.ok) {
    console.error(`[probe] HTTP ${res.status}：${(await res.text()).slice(0, 300)}`)
    process.exit(1)
  }
  const data = await res.json()
  const msg = data?.choices?.[0]?.message ?? {}
  const content = msg.content ?? ''
  const reasoning = msg.reasoning ?? msg.reasoning_content ?? ''
  const usage = data?.usage ?? {}
  const total = usage.completion_tokens ?? (content.length + reasoning.length) / 2 || 0
  const ratio = total ? Math.round((reasoning.length / 4 / total) * 100) : 0
  console.log(`[probe] model=${MODEL}（实际 ${data.model}）`)
  console.log(`[probe] 实际耗时 ${Math.round((Date.now() - sw) / 1000)}s　finish=${data?.choices?.[0]?.finish_reason}`)
  console.log(`[probe] usage=${JSON.stringify(usage)}`)
  console.log(`[probe] content 长度 ${content.length}　思维链长度 ${reasoning.length}（约占输出 ${ratio}%）`)
  if (!content.trim()) {
    console.error('[probe] 返回空 content——max_tokens 可能被思维链吃光')
    process.exit(1)
  }
} catch (e) {
  console.error(`[probe] 失败：${e?.name === 'AbortError' ? 'timeout' : (e?.message ?? e)}`)
  process.exit(1)
} finally {
  clearTimeout(timer)
}
