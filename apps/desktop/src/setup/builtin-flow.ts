import type { AppClient, BuiltinModelInfo, PullInfo } from '@sirus/app-api'

/** What the built-in row shows. */
export type BuiltinPhase =
  | { readonly kind: 'missing' }
  | { readonly kind: 'pulling'; readonly info: PullInfo | null }
  | { readonly kind: 'installed' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'failed'; readonly message: string }

type Calls = Pick<AppClient, 'pullModel' | 'pullInfo' | 'loadModel'>

/** Pure: where the row stands from what the core says (not counting a download in progress). */
export function phaseOf(builtin: BuiltinModelInfo): BuiltinPhase {
  if (builtin.installed && builtin.loaded) return { kind: 'ready' }
  return builtin.installed ? { kind: 'installed' } : { kind: 'missing' }
}

/** Pure: the size line, or a note when the size is not known (a model the user chose). */
export function sizeNote(builtin: BuiltinModelInfo): string {
  return builtin.approxGb > 0 ? `~${builtin.approxGb.toFixed(1)} GB` : 'size depends on the model'
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'That did not work. Try again.'

/**
 * Load the built-in model if it fits. A refusal is not a failure of the download: the model is
 * installed, and the row says why it was not loaded.
 */
export async function loadBuiltin(
  calls: Pick<Calls, 'loadModel'>,
  builtin: BuiltinModelInfo,
): Promise<string | null> {
  try {
    await calls.loadModel({ model: builtin.name, numCtx: builtin.numCtx })
    return null
  } catch (error) {
    return messageOf(error)
  }
}

export interface WatchOptions {
  readonly intervalMs: number
  readonly onProgress: (info: PullInfo) => void
  readonly sleep?: (ms: number) => Promise<void>
}

/**
 * Start the download on the user's click and follow it until it ends. Resolves null when it
 * finished, else why it did not.
 */
export function getBuiltin(
  calls: Calls,
  builtin: BuiltinModelInfo,
  options: WatchOptions,
): Promise<string | null> {
  return watchPull(calls, builtin.name, options)
}

/** Start the download of any model on the user's click and follow it; null when it finished. */
export async function watchPull(
  calls: Pick<Calls, 'pullModel' | 'pullInfo'>,
  model: string,
  options: WatchOptions,
): Promise<string | null> {
  const sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  try {
    let info = await calls.pullModel(model)
    options.onProgress(info)
    while (info.status === 'pulling') {
      await sleep(options.intervalMs)
      info = await calls.pullInfo()
      options.onProgress(info)
    }
    if (info.status === 'idle') return 'The download was cancelled.'
    return info.status === 'done' ? null : (info.error ?? 'The download did not finish.')
  } catch (error) {
    return messageOf(error)
  }
}
