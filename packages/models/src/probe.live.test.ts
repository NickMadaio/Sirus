/**
 * Optional live probe against a local Ollama. Runs only with SIRUS_LIVE=1.
 * Ollama is shared with another app, so this touches exactly one model, at one
 * context, with a long keep-alive: never another model, never keep_alive 0.
 */
import {
  SirusError,
  systemClock,
  type ChatRequest,
  type ChatStats,
  type LoadedModel,
  type ModelDetails,
  type ModelInfo,
  type ModelProvider,
  type ProviderChunk,
} from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { probeModel } from './probe.js'

const LIVE = process.env.SIRUS_LIVE === '1'
const MODEL = 'qwen3.5:4b-q4_K_M'
const NUM_CTX = 16384
const KEEP_ALIVE_SECONDS = 24 * 60 * 60
const BASE = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434'

async function getJson(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE}${path}`, init)
  if (!res.ok) throw new SirusError('provider_unreachable', `${path}: HTTP ${res.status}`)
  return (await res.json()) as Record<string, unknown>
}

function only(name: string): void {
  if (name !== MODEL) throw new Error(`The live probe may only touch ${MODEL}, not ${name}`)
}

const num = (v: unknown): number => (typeof v === 'number' ? v : 0)
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)

function toStats(raw: Record<string, unknown>): ChatStats {
  const ns = (v: unknown): number => num(v) / 1e6
  return {
    loadDurationMs: ns(raw.load_duration),
    promptTokens: num(raw.prompt_eval_count),
    evalTokens: num(raw.eval_count),
    totalDurationMs: ns(raw.total_duration),
    evalDurationMs: ns(raw.eval_duration),
    promptEvalDurationMs: ns(raw.prompt_eval_duration),
    doneReason: raw.done_reason === 'length' ? 'length' : 'stop',
  }
}

function wireMessage(m: ChatRequest['messages'][number]): Record<string, unknown> {
  if (m.role === 'assistant') {
    const calls = m.toolCalls?.map((c) => ({ function: { name: c.name, arguments: c.arguments } }))
    return { role: 'assistant', content: m.content, ...(calls ? { tool_calls: calls } : {}) }
  }
  if (m.role === 'tool') return { role: 'tool', content: m.content, tool_name: m.name }
  return m
}

async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ProviderChunk> {
  only(request.model)
  if (request.keepAlive === 0) throw new Error('keep_alive 0 is never allowed')
  const body = {
    model: request.model,
    stream: false,
    messages: request.messages.map(wireMessage),
    tools: request.tools?.map((t) => ({ type: 'function', function: t })),
    format: request.format,
    think: request.think,
    keep_alive: request.keepAlive,
    options: { num_ctx: request.numCtx, temperature: request.temperature, seed: request.seed },
  }
  const raw = await getJson('/api/chat', { method: 'POST', body: JSON.stringify(body), signal })
  const message = (raw.message ?? {}) as Record<string, unknown>
  if (typeof message.thinking === 'string' && message.thinking) {
    yield { type: 'thinking', delta: message.thinking }
  }
  if (typeof message.content === 'string' && message.content) {
    yield { type: 'content', delta: message.content }
  }
  const calls = (message.tool_calls ?? []) as {
    function: { name: string; arguments: Record<string, unknown> }
  }[]
  if (calls.length > 0) {
    yield {
      type: 'toolCalls',
      calls: calls.map((c, i) => ({
        id: `live-${i}`,
        name: c.function.name,
        arguments: c.function.arguments,
      })),
    }
  }
  yield { type: 'done', stats: toStats(raw) }
}

const provider: ModelProvider = {
  id: 'live-ollama',
  kind: 'ollama',
  chat,
  async listModels(): Promise<readonly ModelInfo[]> {
    const raw = await getJson('/api/tags')
    return ((raw.models ?? []) as Record<string, unknown>[])
      .filter((m) => m.name === MODEL)
      .map((m) => ({ name: MODEL, digest: str(m.digest), sizeBytes: num(m.size) }))
  },
  async loadedModels(): Promise<readonly LoadedModel[]> {
    const raw = await getJson('/api/ps')
    return ((raw.models ?? []) as Record<string, unknown>[])
      .filter((m) => m.name === MODEL)
      .map((m) => ({
        name: MODEL,
        digest: str(m.digest),
        sizeBytes: num(m.size),
        vramBytes: num(m.size_vram),
        contextLength: num(m.context_length) || NUM_CTX,
        expiresAt: str(m.expires_at),
      }))
  },
  async showModel(name: string): Promise<ModelDetails> {
    only(name)
    const raw = await getJson('/api/show', {
      method: 'POST',
      body: JSON.stringify({ model: name }),
    })
    const caps = (raw.capabilities ?? []) as string[]
    const details = (raw.details ?? {}) as Record<string, unknown>
    return {
      name,
      families: [str(details.family, 'unknown')],
      parameterSize: str(details.parameter_size),
      quantization: str(details.quantization_level),
      capabilities: {
        tools: caps.includes('tools'),
        vision: caps.includes('vision'),
        thinking: caps.includes('thinking'),
        embedding: caps.includes('embedding'),
      },
      maxContext: 262144,
    }
  },
}

describe.skipIf(!LIVE)('live probe (SIRUS_LIVE=1)', () => {
  it(
    `probes ${MODEL} at ${NUM_CTX} and builds a valid profile`,
    async () => {
      const profile = await probeModel({
        provider,
        model: MODEL,
        numCtx: NUM_CTX,
        keepAlive: KEEP_ALIVE_SECONDS,
        clock: systemClock,
      })
      expect(profile.model).toBe(MODEL)
      expect(Object.keys(profile.tests)).toHaveLength(11)
      expect(profile.maxUsefulCtx).toBeLessThanOrEqual(NUM_CTX)
    },
    15 * 60 * 1000,
  )
})
