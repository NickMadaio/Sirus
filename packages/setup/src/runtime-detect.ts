import type { DetectedRuntime, RuntimeChoice, Settings } from '@sirus/app-api'
import { ollamaUrlFromEnv } from '@sirus/runtime'
import type { FetchLike } from '@sirus/provider'
import { z } from 'zod'
import { answers, getJson } from './http-probe.js'

export const LLAMA_SERVER_URL = 'http://127.0.0.1:8080'
export const LM_STUDIO_URL = 'http://127.0.0.1:1234'

const VersionSchema = z.object({ version: z.string().min(1) })
const TagsSchema = z.object({ models: z.array(z.unknown()) })
const OpenAiModelsSchema = z.object({ data: z.array(z.unknown()) })

const NAMES: Readonly<Record<RuntimeChoice, string>> = {
  ollama: 'Ollama',
  'llama-server': 'llama-server (llama.cpp)',
  'lm-studio': 'LM Studio',
}

/** What `settings.runtime` becomes when the user picks one of the detected runtimes. */
export function runtimeSettingsFor(choice: RuntimeChoice, baseUrl: string): Settings['runtime'] {
  return choice === 'ollama' ? { kind: 'ollama', baseUrl } : { kind: 'openai-compatible', baseUrl }
}

const trimSlash = (url: string): string => url.replace(/\/+$/, '')

/** The address each runtime is looked for at. Ollama honours the saved URL (for `OLLAMA_HOST`). */
export function runtimeAddresses(
  settings: Settings,
  env: Readonly<Record<string, string | undefined>> = {},
): Readonly<Record<RuntimeChoice, string>> {
  const savedOllama = settings.runtime.kind === 'ollama' ? trimSlash(settings.runtime.baseUrl) : ''
  return {
    ollama: savedOllama === '' ? trimSlash(ollamaUrlFromEnv(env)) : savedOllama,
    'llama-server': LLAMA_SERVER_URL,
    'lm-studio': LM_STUDIO_URL,
  }
}

async function detectOllama(fetch: FetchLike, baseUrl: string) {
  const [version, tags] = await Promise.all([
    getJson(fetch, `${baseUrl}/api/version`),
    getJson(fetch, `${baseUrl}/api/tags`),
  ])
  const v = VersionSchema.safeParse(version)
  const t = TagsSchema.safeParse(tags)
  return {
    reachable: v.success || t.success,
    ...(v.success ? { version: v.data.version } : {}),
    ...(t.success ? { modelCount: t.data.models.length } : {}),
  }
}

async function detectOpenAiLike(fetch: FetchLike, baseUrl: string, needsHealth: boolean) {
  const [healthy, models] = await Promise.all([
    needsHealth ? answers(fetch, `${baseUrl}/health`) : Promise.resolve(true),
    getJson(fetch, `${baseUrl}/v1/models`),
  ])
  const parsed = OpenAiModelsSchema.safeParse(models)
  return {
    reachable: healthy && parsed.success,
    ...(parsed.success ? { modelCount: parsed.data.data.length } : {}),
  }
}

function isSelected(choice: RuntimeChoice, address: string, settings: Settings): boolean {
  const { kind, baseUrl } = settings.runtime
  if (choice === 'ollama') return kind === 'ollama'
  return kind === 'openai-compatible' && trimSlash(baseUrl) === address
}

/**
 * Look for the local runtimes SIRUS speaks to: Ollama, llama-server and LM Studio, each at its
 * usual address, with a short timeout. Reads only; nothing is loaded or changed.
 */
export async function detectRuntimes(
  fetch: FetchLike,
  settings: Settings,
  env: Readonly<Record<string, string | undefined>> = {},
): Promise<readonly DetectedRuntime[]> {
  const addresses = runtimeAddresses(settings, env)
  const [ollama, llama, studio] = await Promise.all([
    detectOllama(fetch, addresses.ollama),
    detectOpenAiLike(fetch, addresses['llama-server'], true),
    detectOpenAiLike(fetch, addresses['lm-studio'], false),
  ])
  const found: readonly [RuntimeChoice, Awaited<ReturnType<typeof detectOllama>>][] = [
    ['ollama', ollama],
    ['llama-server', llama],
    ['lm-studio', studio],
  ]
  return found.map(([kind, result]) => ({
    kind,
    name: NAMES[kind],
    baseUrl: addresses[kind],
    selected: isSelected(kind, addresses[kind], settings),
    ...result,
  }))
}
