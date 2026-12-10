const GIB = 1024 ** 3

/**
 * SIRUS's built-in model: the small model that runs the chat bar and routes requests, so the
 * harness works the moment a runtime is there. The names and sizes live here and nowhere else;
 * the user can pick another in settings (`orchestratorModel`).
 */
export const BUILTIN_MODEL = { name: 'qwen3.5:2b', approxGb: 2.7 } as const
/** The same job on a machine with little memory. */
export const BUILTIN_MODEL_LOW_MEMORY = { name: 'qwen3.5:0.8b', approxGb: 1 } as const
/** A machine with this much memory or less gets the smaller one (8 GiB). */
export const LOW_MEMORY_BYTES = 8 * GIB
/** The built-in model is loaded with a modest window: it routes and answers short things. */
export const BUILTIN_NUM_CTX = 8192

export interface BuiltinModel {
  readonly name: string
  /** About how big the download is, in GB (a rounded figure for the screen). */
  readonly approxGb: number
}

/**
 * The built-in model for this machine. A model the user chose in settings wins, with no size
 * known (the app then shows the name only).
 */
export function builtinModelFor(totalMemBytes: number, override?: string): BuiltinModel {
  const chosen = override?.trim()
  if (chosen !== undefined && chosen !== '') return { name: chosen, approxGb: 0 }
  return totalMemBytes <= LOW_MEMORY_BYTES ? BUILTIN_MODEL_LOW_MEMORY : BUILTIN_MODEL
}
