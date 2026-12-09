import { z } from 'zod'
import type { RuntimeConfig } from './config.js'
import type { FetchLike } from '@sirus/provider'

const VersionSchema = z.object({ version: z.string().min(1) })

const UNKNOWN = 'unknown'

/** The runtime's version, for the profile. Only Ollama reports one; any failure is `unknown`. */
export async function fetchRuntimeVersion(
  config: RuntimeConfig,
  fetchFn: FetchLike,
  signal?: AbortSignal,
): Promise<string> {
  if (config.kind !== 'ollama') return UNKNOWN
  try {
    const response = await fetchFn(`${config.baseUrl}/api/version`, {
      method: 'GET',
      ...(signal === undefined ? {} : { signal }),
    })
    if (!response.ok) return UNKNOWN
    return VersionSchema.parse(await response.json()).version
  } catch {
    return UNKNOWN
  }
}
