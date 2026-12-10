import { DecisionError, type DecisionBackend } from './backend.js'
import {
  DecisionRequestSchema,
  DecisionResponseSchema,
  type DecisionRequest,
  type DecisionResponse,
} from './schemas.js'

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export const DECISION_PATH = '/v1/systemone'
export const DEFAULT_TIMEOUT_MS = 10_000

export interface OllamaBackendOptions {
  readonly baseUrl: string
  readonly fetch?: FetchLike
  /** Per call; a caller's own signal is honoured as well. */
  readonly timeoutMs?: number
}

async function errorText(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    const message: unknown =
      typeof body === 'object' && body !== null ? Reflect.get(body, 'error') : undefined
    if (typeof message === 'string') return message
  } catch {
    // Not JSON: the status says enough.
  }
  return `HTTP ${String(response.status)}`
}

function failureFor(response: Response, message: string, model: string): DecisionError {
  if (response.status === 404) {
    return new DecisionError(`The decision model ${model} is not installed.`, 'not_found')
  }
  return new DecisionError(`The decision call was refused: ${message}`, 'rejected')
}

function classify(error: unknown, signal: AbortSignal, timeout: AbortSignal): DecisionError {
  if (error instanceof DecisionError) return error
  if (timeout.aborted) return new DecisionError('The decision model took too long.', 'timeout')
  if (signal.aborted) return new DecisionError('The decision call was cancelled.', 'cancelled')
  return new DecisionError('The decision model could not be reached.', 'unreachable')
}

/** The Ollama `/v1/systemone` backend: one POST, validated both ways. */
export function createOllamaDecisionBackend(options: OllamaBackendOptions): DecisionBackend {
  const base = options.baseUrl.replace(/\/+$/, '')
  const send: FetchLike = options.fetch ?? ((url, init) => globalThis.fetch(url, init))
  return {
    id: 'ollama',
    async decide(request: DecisionRequest, signal?: AbortSignal): Promise<DecisionResponse> {
      const valid = DecisionRequestSchema.parse(request)
      const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
      try {
        const response = await send(`${base}${DECISION_PATH}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(valid),
          signal: combined,
        })
        if (!response.ok) {
          throw failureFor(response, await errorText(response), valid.model)
        }
        const parsed = DecisionResponseSchema.safeParse(await response.json())
        if (!parsed.success) {
          throw new DecisionError('The decision model answered in an unexpected shape.', 'invalid')
        }
        return parsed.data
      } catch (error) {
        throw classify(error, signal ?? combined, timeout)
      }
    },
  }
}
