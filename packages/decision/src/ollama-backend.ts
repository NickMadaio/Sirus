import { DecisionError, type DecisionBackend } from './backend.js'
import {
  DecisionRequestSchema,
  DecisionResponseSchema,
  type DecisionRequest,
  type DecisionResponse,
} from './schemas.js'

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export const DECISION_PATH = '/v1/systemone'

/**
 * One timeout per purpose. A turn's routing waits no longer than this, then the rules decide;
 * the Test button is a click, so it waits for a first load.
 */
export const DECISION_TIMEOUT_MS = { turn: 1500, test: 30_000, warm: 60_000 } as const

export interface OllamaBackendOptions {
  readonly baseUrl: string
  readonly fetch?: FetchLike
  /** Per call; a caller's own signal is honoured as well. */
  readonly timeoutMs?: number
}

/** The runtime's own error message, when its body is JSON with one. */
async function errorMessage(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json()
    const message: unknown =
      typeof body === 'object' && body !== null ? Reflect.get(body, 'error') : undefined
    return typeof message === 'string' ? message : undefined
  } catch {
    return undefined
  }
}

export const TOO_OLD_MESSAGE = 'Ollama is too old for decision models (needs 0.35+).'

/**
 * A 404 can be the model or the route. Ollama answers a missing model with a JSON error and a
 * missing route (a runtime without `/v1/systemone`) with a bare "404 page not found".
 */
function failureFor(response: Response, message: string | undefined, model: string): DecisionError {
  if (response.status === 404) {
    return message === undefined
      ? new DecisionError(TOO_OLD_MESSAGE, 'unsupported')
      : new DecisionError(`The decision model ${model} is not installed.`, 'not_found')
  }
  const text = message ?? `HTTP ${String(response.status)}`
  return new DecisionError(`The decision call was refused: ${text}`, 'rejected')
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
      const timeout = AbortSignal.timeout(options.timeoutMs ?? DECISION_TIMEOUT_MS.turn)
      const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
      try {
        const response = await send(`${base}${DECISION_PATH}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(valid),
          signal: combined,
        })
        if (!response.ok) {
          throw failureFor(response, await errorMessage(response), valid.model)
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
