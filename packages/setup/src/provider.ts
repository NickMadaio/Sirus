import type { Settings } from '@sirus/app-api'
import type { ModelProvider } from '@sirus/contracts'
import { createOllamaProvider, createOpenAICompatibleProvider } from '@sirus/provider'
import type { SetupDeps } from './types.js'

/** The model provider for the saved runtime (or the test's own). */
export function createRuntimeProvider(
  deps: SetupDeps,
  runtime: Settings['runtime'],
): ModelProvider {
  if (deps.createProvider !== undefined) return deps.createProvider(runtime, deps.fetch)
  return runtime.kind === 'ollama'
    ? createOllamaProvider({ baseUrl: runtime.baseUrl, fetch: deps.fetch })
    : createOpenAICompatibleProvider({ baseUrl: runtime.baseUrl, fetch: deps.fetch })
}
