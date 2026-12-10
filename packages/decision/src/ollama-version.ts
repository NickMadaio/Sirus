import { z } from 'zod'

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

/** The first Ollama that answers `/v1/systemone`. */
export const MIN_OLLAMA_VERSION = [0, 35, 0] as const

const VersionBody = z.object({ version: z.string() })

/** `0.35.1`, `v0.36.0-rc1` and the like as numbers; undefined when it is not a version. */
export function parseVersion(text: string): readonly [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(text.trim())
  if (match === null) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)]
}

export function atLeast(
  version: readonly number[],
  minimum: readonly number[] = MIN_OLLAMA_VERSION,
): boolean {
  for (const [index, wanted] of minimum.entries()) {
    const have = version[index] ?? 0
    if (have !== wanted) return have > wanted
  }
  return true
}

/**
 * Whether the runtime is new enough for decision models. `unknown` when it cannot say (an
 * unreachable runtime, an odd answer): the call itself will tell, so that is not a refusal.
 */
export async function decisionSupport(
  baseUrl: string,
  fetch: FetchLike,
  signal?: AbortSignal,
): Promise<'ok' | 'too_old' | 'unknown'> {
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/version`, {
      ...(signal === undefined ? {} : { signal }),
    })
    if (!response.ok) return 'unknown'
    const parsed = VersionBody.safeParse(await response.json())
    const version = parsed.success ? parseVersion(parsed.data.version) : undefined
    if (version === undefined) return 'unknown'
    return atLeast(version) ? 'ok' : 'too_old'
  } catch {
    return 'unknown'
  }
}
