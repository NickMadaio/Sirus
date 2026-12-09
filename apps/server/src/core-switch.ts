import type { SirusCore } from '@sirus/runtime'

type Listener = Parameters<SirusCore['subscribe']>[0]

export interface CoreSwitch extends SirusCore {
  /** New turns use `next`; turns already running finish on the core that started them. */
  replace(next: SirusCore): void
}

/**
 * One `SirusCore` that can be swapped under the server when settings change. Sessions live on
 * disk, so a new core sees them all. A turn's later calls (answer, cancel, steer) go to the core
 * that started it, and a replaced core closes once its last turn ends.
 */
export function createCoreSwitch(initial: SirusCore): CoreSwitch {
  let current = initial
  let owners: ReadonlyMap<string, SirusCore> = new Map()
  let running: ReadonlyMap<SirusCore, number> = new Map()
  let retired: ReadonlySet<SirusCore> = new Set()
  let listeners: readonly Listener[] = []
  let detach: ReadonlyMap<SirusCore, () => void> = new Map()

  const forward: Listener = (event) => {
    for (const listener of listeners) listener(event)
  }
  const watch = (core: SirusCore): void => {
    detach = new Map([...detach, [core, core.subscribe(forward)]])
  }
  const count = (core: SirusCore): number => running.get(core) ?? 0
  const setCount = (core: SirusCore, value: number): void => {
    running = new Map([...running, [core, value]])
  }
  const ownerOf = (turnId: string): SirusCore => owners.get(turnId) ?? current

  const release = async (core: SirusCore): Promise<void> => {
    setCount(core, count(core) - 1)
    if (retired.has(core) && count(core) === 0) {
      detach.get(core)?.()
      await core.close()
    }
  }

  watch(initial)

  return {
    get sessions() {
      return current.sessions
    },
    async startTurn(sessionId, options) {
      const core = current
      const started = await core.startTurn(sessionId, options)
      owners = new Map([...owners, [started.turnId, core]])
      setCount(core, count(core) + 1)
      void started.done.then(() => {
        owners = new Map([...owners].filter(([id]) => id !== started.turnId))
        return release(core)
      })
      return started
    },
    answer: (turnId, payload) => ownerOf(turnId).answer(turnId, payload),
    pendingAsk: (turnId) => ownerOf(turnId).pendingAsk(turnId),
    cancel: (turnId) => {
      ownerOf(turnId).cancel(turnId)
    },
    steer: (turnId, text) => {
      ownerOf(turnId).steer(turnId, text)
    },
    undo: (turnId) => (turnId === undefined ? current : ownerOf(turnId)).undo(turnId),
    models: () => current.models(),
    health: () => current.health(),
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    replace(next) {
      const previous = current
      current = next
      watch(next)
      if (count(previous) === 0) {
        detach.get(previous)?.()
        void previous.close()
      } else {
        retired = new Set([...retired, previous])
      }
    },
    async close() {
      const all = new Set([current, ...retired])
      await Promise.all([...all].map((core) => core.close()))
    },
  }
}
