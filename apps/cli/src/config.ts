import {
  createOllamaProvider,
  createOpenAICompatibleProvider,
  type FetchLike,
} from '@sirus/provider'
import type { ModelProvider } from '@sirus/contracts'
import { z } from 'zod'
import { CliFailure, parseCliInput } from './cli-failure.js'

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434'
const DEFAULT_OLLAMA_PORT = '11434'

const RuntimeOptionsSchema = z.object({
  runtime: z.enum(['ollama', 'openai']).default('ollama'),
  baseUrl: z.url({ protocol: /^https?$/ }).optional(),
})

export interface RuntimeConfig {
  readonly kind: 'ollama' | 'openai'
  readonly baseUrl: string
}

/** `OLLAMA_HOST` may be `host`, `host:port` or a full URL, and `0.0.0.0` means "this machine". */
export function normalizeOllamaHost(host: string): string {
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(host)
  const url = new URL(hasScheme ? host : `http://${host}`)
  if (!hasScheme && url.port === '') url.port = DEFAULT_OLLAMA_PORT
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1'
  return url.toString().replace(/\/+$/, '')
}

/** Choose the runtime from `--runtime` and `--base-url`, falling back to `OLLAMA_HOST`. */
export function resolveRuntime(
  raw: { readonly runtime?: string | undefined; readonly baseUrl?: string | undefined },
  vars: Readonly<Record<string, string | undefined>>,
): RuntimeConfig {
  const options = parseCliInput(RuntimeOptionsSchema, raw, 'runtime options')
  if (options.runtime === 'openai') {
    if (options.baseUrl === undefined) {
      throw new CliFailure('--runtime openai needs --base-url <url> of the server')
    }
    return { kind: 'openai', baseUrl: options.baseUrl }
  }
  const host = vars.OLLAMA_HOST
  const fromEnv = host === undefined || host === '' ? undefined : host
  const baseUrl =
    options.baseUrl ?? (fromEnv === undefined ? DEFAULT_OLLAMA_URL : normalizeOllamaHost(fromEnv))
  return { kind: 'ollama', baseUrl }
}

export function createProviderFor(config: RuntimeConfig, fetchFn: FetchLike): ModelProvider {
  return config.kind === 'ollama'
    ? createOllamaProvider({ baseUrl: config.baseUrl, fetch: fetchFn })
    : createOpenAICompatibleProvider({ baseUrl: config.baseUrl, fetch: fetchFn })
}
