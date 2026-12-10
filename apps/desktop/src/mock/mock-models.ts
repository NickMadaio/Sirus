import { AppApiError, type AppClient, type ModelSummary, type PullInfo } from '@sirus/app-api'

const GIB = 1024 ** 3
const TOTAL_BYTES = 32 * GIB
const GPU_BUDGET_BYTES = 21 * GIB
const MARGIN_BYTES = 1.5 * GIB
/** A made-up cost of a context, so the mock can say what loading would take. */
const MOCK_CONTEXT_BYTES = 3 * GIB
const OTHER_APPS_BYTES = 6 * GIB
const PULL_STEPS = 8
const PULL_STEP_MS = 350
const MOCK_PULL_BYTES = Math.round(2.7 * GIB)

type SystemMemory = Awaited<ReturnType<AppClient['systemMemory']>>
type PullClient = Pick<
  AppClient,
  'systemMemory' | 'loadModel' | 'pullInfo' | 'pullModel' | 'cancelPull'
>

export interface MockModelsAccess {
  readonly get: () => readonly ModelSummary[]
  readonly set: (next: readonly ModelSummary[]) => void
}

export interface MockModels {
  readonly client: PullClient
  /** The model list with what loading each would take, for `models()`. */
  withFit(models: readonly ModelSummary[]): readonly ModelSummary[]
  onPull(listener: (info: PullInfo) => void): () => void
}

const heldBytes = (model: ModelSummary): number => model.loadedBytes ?? model.sizeBytes

/** Models that run the "pull" and "load" screens in `?mock`: nothing is downloaded or loaded. */
export function createMockModels(access: MockModelsAccess, now: () => number): MockModels {
  let pull: PullInfo = { status: 'idle' }
  let listeners: readonly ((info: PullInfo) => void)[] = []

  const loadedHere = (): readonly ModelSummary[] => access.get().filter((model) => model.loaded)
  const sirusBytes = (): number =>
    loadedHere()
      .filter((model) => model.ownedBySirus)
      .reduce((sum, model) => sum + heldBytes(model), 0)
  const otherBytes = (): number =>
    loadedHere()
      .filter((model) => !model.ownedBySirus)
      .reduce((sum, model) => sum + heldBytes(model), 0) + OTHER_APPS_BYTES

  const memory = (): SystemMemory => ({
    totalBytes: TOTAL_BYTES,
    availableBytes: Math.max(0, TOTAL_BYTES - sirusBytes() - otherBytes() - 4 * GIB),
    gpuBudgetBytes: GPU_BUDGET_BYTES,
    marginBytes: MARGIN_BYTES,
    sirusBytes: sirusBytes(),
    otherBytes: otherBytes() - OTHER_APPS_BYTES,
    loaded: loadedHere().map((model) => ({
      name: model.name,
      sizeBytes: heldBytes(model),
      vramBytes: heldBytes(model),
      contextLength: model.contextLength ?? 8192,
      expiresAt: new Date(now() + 30 * 60_000).toISOString(),
      owner: model.ownedBySirus ? ('sirus' as const) : ('other' as const),
    })),
  })

  const needs = (model: ModelSummary): number => model.sizeBytes + MOCK_CONTEXT_BYTES
  const room = (): number =>
    Math.max(
      0,
      Math.min(
        GPU_BUDGET_BYTES - sirusBytes() - (otherBytes() - OTHER_APPS_BYTES),
        memory().availableBytes - MARGIN_BYTES,
      ),
    )

  const publish = (next: PullInfo): PullInfo => {
    pull = next
    for (const listener of listeners) listener(next)
    return next
  }

  const finishPull = (name: string): void => {
    const known = access.get().some((model) => model.name === name)
    if (!known) {
      access.set([
        ...access.get(),
        {
          name,
          sizeBytes: MOCK_PULL_BYTES,
          capabilities: { tools: true, vision: false, thinking: false, embedding: false },
          loaded: false,
          ownedBySirus: false,
        },
      ])
    }
    publish({ status: 'done', model: name })
  }

  const tick = (name: string, step: number): void => {
    // A cancelled (or replaced) download stops here.
    if (pull.status !== 'pulling' || pull.model !== name) return
    if (step >= PULL_STEPS) {
      finishPull(name)
      return
    }
    publish({
      status: 'pulling',
      model: name,
      step: 'pulling model',
      completedBytes: Math.round((MOCK_PULL_BYTES * step) / PULL_STEPS),
      totalBytes: MOCK_PULL_BYTES,
    })
    setTimeout(() => {
      tick(name, step + 1)
    }, PULL_STEP_MS)
  }

  return {
    withFit: (models) =>
      models.map((model) =>
        model.loaded
          ? model
          : { ...model, loadFit: { needsBytes: needs(model), fits: needs(model) <= room() } },
      ),
    client: {
      systemMemory: () => Promise.resolve(memory()),
      loadModel: ({ model, numCtx }) => {
        const found = access.get().find((entry) => entry.name === model)
        if (found === undefined) {
          return Promise.reject(
            new AppApiError('model_not_found', `${model} is not installed.`, 404),
          )
        }
        if (found.loaded) {
          return Promise.resolve({
            model,
            numCtx: found.contextLength ?? 8192,
            status: 'already_loaded' as const,
          })
        }
        if (needs(found) > room()) {
          return Promise.reject(
            new AppApiError(
              'wont_fit',
              `${model} needs about ${(needs(found) / GIB).toFixed(1)} GB, but only ${(room() / GIB).toFixed(1)} GB is free. SIRUS will not unload another app's model.`,
              409,
            ),
          )
        }
        const context = numCtx ?? 8192
        access.set(
          access.get().map((entry) =>
            entry.name === model
              ? {
                  ...entry,
                  loaded: true,
                  ownedBySirus: true,
                  contextLength: context,
                  loadedBytes: needs(entry),
                }
              : entry,
          ),
        )
        return Promise.resolve({ model, numCtx: context, status: 'loaded' as const })
      },
      pullInfo: () => Promise.resolve(pull),
      cancelPull: () =>
        Promise.resolve(pull.status === 'pulling' ? publish({ status: 'idle' }) : pull),
      pullModel: (model) => {
        if (pull.status === 'pulling') {
          return Promise.reject(
            new AppApiError('pull_busy', `Already downloading ${pull.model ?? 'a model'}.`, 409),
          )
        }
        const started = publish({ status: 'pulling', model, step: 'starting' })
        setTimeout(() => {
          tick(model, 1)
        }, PULL_STEP_MS)
        return Promise.resolve(started)
      },
    },
    onPull(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
  }
}
