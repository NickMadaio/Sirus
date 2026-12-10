import { SirusError } from '@sirus/contracts'
import type { SirusCore } from '@sirus/runtime'

type Listener = Parameters<SirusCore['subscribe']>[0]

export interface CoreSwitch extends SirusCore {
  /** Swap in a new core. Only legal while no turn runs (see `whileIdle`). */
  replace(next: SirusCore): void
  /** True while any turn is starting or running. */
  busy(): boolean
  /**
   * Run `work` (a settings change that ends in `replace`) only when no turn is running, and keep
   * new turns out until it finishes. Two cores never overlap, so two turns can never write one
   * session's history at once. Fails with a 409-style conflict otherwise.
   */
  whileIdle<T>(work: () => Promise<T>): Promise<T>
}

const conflict = (message: string): SirusError =>
  new SirusError('validation', message, { details: { conflict: true } })

/**
 * One `SirusCore` that can be swapped under the server when settings change. Sessions live on
 * disk, so a new core sees them all. A change is refused while a turn runs rather than letting
 * the old core finish beside the new one: both would then write the same session files with no
 * shared write queue.
 */
export function createCoreSwitch(initial: SirusCore): CoreSwitch {
  let current = initial
  let running = 0
  let changing = false
  let listeners: readonly Listener[] = []
  const forward: Listener = (event) => {
    for (const listener of listeners) listener(event)
  }
  let detach = initial.subscribe(forward)

  return {
    get sessions() {
      return current.sessions
    },
    get projects() {
      return current.projects
    },
    get skills() {
      return current.skills
    },
    async startTurn(sessionId, options) {
      if (changing) {
        throw conflict('Settings are being saved. Try again in a moment.')
      }
      running += 1
      try {
        const started = await current.startTurn(sessionId, options)
        void started.done.then(() => {
          running -= 1
        })
        return started
      } catch (error) {
        running -= 1
        throw error
      }
    },
    answer: (turnId, payload) => current.answer(turnId, payload),
    pendingAsk: (turnId) => current.pendingAsk(turnId),
    cancel: (turnId) => {
      current.cancel(turnId)
    },
    steer: (turnId, text) => {
      current.steer(turnId, text)
    },
    undo: (turnId) => current.undo(turnId),
    models: () => current.models(),
    unloadModel(name, options) {
      // A reply starting or running may need the model: the switch knows before the core does.
      if (running > 0 || changing) {
        return Promise.reject(conflict(`A chat is still running, so ${name} was left loaded.`))
      }
      return current.unloadModel(name, options)
    },
    memoryStatus: () => current.memoryStatus(),
    loadModel: (model, numCtx) => current.loadModel(model, numCtx),
    decisionStatus: () => current.decisionStatus(),
    warmDecisionModel: () => current.warmDecisionModel(),
    pullModel: (name, signal) => current.pullModel(name, signal),
    health: () => current.health(),
    screenAccess: () => current.screenAccess(),
    requestScreenAccess: () => current.requestScreenAccess(),
    computerPermissions: () => current.computerPermissions(),
    requestComputerPermission: (kind) => current.requestComputerPermission(kind),
    resetComputerPermissions: () => current.resetComputerPermissions(),
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
    busy: () => running > 0,
    async whileIdle(work) {
      if (running > 0) {
        throw conflict(
          'Settings cannot change while a reply is running. Wait for it to finish or stop it, then save again.',
        )
      }
      if (changing) throw conflict('Settings are already being saved.')
      changing = true
      try {
        return await work()
      } finally {
        changing = false
      }
    },
    replace(next) {
      if (running > 0) throw conflict('Cannot swap the core while a turn is running.')
      const previous = current
      detach()
      current = next
      detach = next.subscribe(forward)
      void previous.close()
    },
    async close() {
      detach()
      await current.close()
    },
  }
}
