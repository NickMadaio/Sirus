import type { InstallProgress } from './installer.js'

export type BrowserStatus = 'missing' | 'downloading' | 'ready' | 'error'

/** What the app shows: where the browser stands and, while downloading, how far it is. */
export interface BrowserState {
  readonly status: BrowserStatus
  readonly version?: string
  readonly progress?: InstallProgress
  readonly error?: string
}

export type StateListener = (state: BrowserState) => void

/** A small observable holder for the manager's state. Never mutates what it hands out. */
export interface StateHolder {
  get(): BrowserState
  set(next: BrowserState): void
  subscribe(listener: StateListener): () => void
}

export function createStateHolder(initial: BrowserState): StateHolder {
  let state = initial
  let listeners: readonly StateListener[] = []
  return {
    get: () => state,
    set(next) {
      state = next
      for (const listener of listeners) listener(next)
    },
    subscribe(listener) {
      listeners = [...listeners, listener]
      return () => {
        listeners = listeners.filter((entry) => entry !== listener)
      }
    },
  }
}
