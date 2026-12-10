import type { AppClient, PullInfo } from '@sirus/app-api'

type Calls = Pick<AppClient, 'pullModel' | 'pullInfo'>

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'That did not work. Try again.'

export interface WatchOptions {
  readonly intervalMs: number
  readonly onProgress: (info: PullInfo) => void
  readonly sleep?: (ms: number) => Promise<void>
}

/**
 * Start the download of a model on the user's click and follow it until it ends. Resolves null
 * when it finished, else why it did not.
 */
export async function watchPull(
  calls: Calls,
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
