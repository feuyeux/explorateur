// llm.ts — OpenAI 兼容网关调用、.env 凭据加载与 JSON 抽取（library 模块）。
//
// 供 ai-daily、objective-news 等需要批量改写/归纳的 skill 共用。
// 凭据只从环境变量或仓库根 `.env` 读取，永不入库、永不落日志。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { ROOT } from './data.js'

export interface GatewayConfig {
  base: string | undefined
  key: string | undefined
  model: string
  available: boolean
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  maxTokens?: number
  temperature?: number
  timeoutMs?: number
  extraBody?: Record<string, unknown> | null
}

/** 从仓库根 `.env` 读取键值对（不写入 process.env，纯函数便于单测）。 */
export function loadDotEnv(root: string = ROOT): Record<string, string> {
  const p = join(root, '.env')
  if (!existsSync(p)) return {}
  const out: Record<string, string> = {}
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!m) continue
    out[m[1]!] = m[2]!.replace(/^["']|["']$/g, '')
  }
  return out
}

/**
 * 网关配置：环境变量优先于 `.env`。
 * 默认走 `fuyao-coding`（翻译+压缩不需要长推理链）；改模型须显式设 LLM_FUYAO_MODEL。
 */
export function gatewayConfig(env: Record<string, string> = loadDotEnv()): GatewayConfig {
  const base = process.env['LLM_FUYAO_BASE_URL'] || env['LLM_FUYAO_BASE_URL']
  const key = process.env['LLM_FUYAO_API_KEY'] || env['LLM_FUYAO_API_KEY']
  const model = process.env['LLM_FUYAO_MODEL'] || env['LLM_FUYAO_MODEL'] || 'fuyao-coding'
  return { base, key, model, available: Boolean(base && key) }
}

/** 调用 OpenAI 兼容 `/chat/completions`，带 AbortController 超时。 */
export async function chat(
  cfg: GatewayConfig,
  messages: readonly ChatMessage[],
  opts: ChatOptions = {},
): Promise<string> {
  if (!cfg.available || !cfg.base || !cfg.key) throw new Error('gateway unavailable')
  const { maxTokens = 6800, temperature = 0.2, timeoutMs = 240_000, extraBody = null } = opts
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const body: Record<string, unknown> = {
      model: cfg.model,
      messages,
      max_tokens: maxTokens,
      temperature,
    }
    if (extraBody) Object.assign(body, extraBody)
    const res = await fetch(`${cfg.base.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      signal: ac.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.key}`,
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`gateway HTTP ${res.status}`)
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> }
    const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('gateway returned empty content')
    }
    return content
  } finally {
    clearTimeout(timer)
  }
}

/** 带一次瞬时失败重试的 chat（纪律 17：连试 2 次不收敛就停）。 */
export async function chatWithRetry(
  cfg: GatewayConfig,
  messages: readonly ChatMessage[],
  opts: ChatOptions = {},
  retries = 1,
  retryDelayMs = 1500,
): Promise<string> {
  let lastErr: unknown
  for (let i = 0; i <= retries; i++) {
    try {
      return await chat(cfg, messages, opts)
    } catch (e) {
      lastErr = e
      if (i < retries) await new Promise((r) => setTimeout(r, retryDelayMs))
    }
  }
  throw lastErr
}

function stripJsonFence(text: string): string {
  const t = text.trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t)
  return fence ? fence[1]!.trim() : t
}

/** 从可能带 markdown 围栏的输出里抠出 JSON 数组。 */
export function extractJsonArray(text: unknown): unknown[] | null {
  if (typeof text !== 'string') return null
  const t = stripJsonFence(text)
  const start = t.indexOf('[')
  const end = t.lastIndexOf(']')
  if (start < 0 || end <= start) return null
  try {
    const v: unknown = JSON.parse(t.slice(start, end + 1))
    return Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

/** 从可能带 markdown 围栏的输出里抠出 JSON 对象。 */
export function extractJsonObject(text: unknown): Record<string, unknown> | null {
  if (typeof text !== 'string') return null
  const t = stripJsonFence(text)
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const v: unknown = JSON.parse(t.slice(start, end + 1))
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}
