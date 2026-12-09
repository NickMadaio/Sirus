import {
  createOllamaProvider,
  createOpenAICompatibleProvider,
  type FetchLike,
} from '@sirus/provider'
import type { ModelProvider } from '@sirus/contracts'
import { DEFAULT_OLLAMA_URL, normalizeOllamaHost, ollamaUrlFromEnv } from '@sirus/runtime'
import { z } from 'zod'
import { CliFailure, parseCliInput } from './cli-failure.js'

export { DEFAULT_OLLAMA_URL, normalizeOllamaHost }

const RuntimeOptionsSchema = z.object({
  runtime: z.enum(['ollama', 'openai']).default('ollama'),
  baseUrl: z.url({ protocol: /^https?$/ }).optional(),
})

export interface RuntimeConfig {
  readonly kind: 'ollama' | 'openai'
  readonly baseUrl: string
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
  return { kind: 'ollama', baseUrl: options.baseUrl ?? ollamaUrlFromEnv(vars) }
}

export function createProviderFor(config: RuntimeConfig, fetchFn: FetchLike): ModelProvider {
  return config.kind === 'ollama'
    ? createOllamaProvider({ baseUrl: config.baseUrl, fetch: fetchFn })
    : createOpenAICompatibleProvider({ baseUrl: config.baseUrl, fetch: fetchFn })
}
