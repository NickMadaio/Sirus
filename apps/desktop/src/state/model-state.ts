import { signal, type Signal } from '@preact/signals'
import {
  AppApiError,
  type AppClient,
  type ModelSummary,
  type PullInfo,
  type SystemMemory,
} from '@sirus/app-api'
import type { UnloadResult } from './unload-result.js'

/** What the app knows about memory and the loaded models, and the calls that change them. */
export interface ModelState {
  /** Memory and the loaded models, as the core last said; null until asked. */
  readonly memory: Signal<SystemMemory | null>
  /** The model download, as the core last said; null until asked. */
  readonly pull: Signal<PullInfo | null>
  /** Ask again for memory and the model list (after a load, an unload or a download). */
  refreshMemory(): Promise<void>
  /** Load a model that fits. Resolves null when loaded, else why not in plain words. */
  loadModel(model: string, numCtx?: number): Promise<string | null>
  /**
   * Unload a model. `confirmed` is the user's yes for one another app loaded; without it the
   * core refuses that model. Resolves null when done, else why not.
   */
  unloadModel(model: string, confirmed?: boolean): Promise<UnloadResult>
  /** Start a download on the user's click. Resolves null when started, else why not. */
  pullModel(name: string): Promise<string | null>
  /** A download frame arrived; the app is told again once it ends. */
  onPullStatus(info: PullInfo): void
}

const messageOf = (error: unknown): string =>
  error instanceof AppApiError || error instanceof Error ? error.message : 'Something went wrong'

export function createModelState(
  client: AppClient,
  models: Signal<readonly ModelSummary[]>,
): ModelState {
  const memory = signal<SystemMemory | null>(null)
  const pull = signal<PullInfo | null>(null)

  const refreshMemory = async (): Promise<void> => {
    // A core that cannot say leaves what the app already knows.
    const [nextMemory, nextModels] = await Promise.all([
      client.systemMemory().catch(() => memory.value),
      client.models().catch(() => models.value),
    ])
    memory.value = nextMemory
    models.value = nextModels
  }

  const attempt = async (work: () => Promise<unknown>): Promise<string | null> => {
    try {
      await work()
      return null
    } catch (caught) {
      return messageOf(caught)
    } finally {
      await refreshMemory()
    }
  }

  return {
    memory,
    pull,
    refreshMemory,
    loadModel: (model, numCtx) =>
      attempt(() => client.loadModel({ model, ...(numCtx === undefined ? {} : { numCtx }) })),
    unloadModel: async (model, confirmed) => {
      try {
        await client.unloadModel(model, confirmed)
        return null
      } catch (caught) {
        if (caught instanceof AppApiError && caught.code === 'needs_confirm') {
          return { needsConfirm: true, message: caught.message }
        }
        return messageOf(caught)
      } finally {
        await refreshMemory()
      }
    },
    pullModel: async (name) => {
      try {
        pull.value = await client.pullModel(name)
        return null
      } catch (caught) {
        return messageOf(caught)
      }
    },
    onPullStatus(info) {
      pull.value = info
      if (info.status === 'done') void refreshMemory()
    },
  }
}
