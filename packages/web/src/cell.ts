/** A value one process shares between the providers of every core it builds. */
export interface Cell<T> {
  get(): T
  set(next: T): void
}

/** What the browser scraper must remember: its daily window and any bot-check block. */
export interface BrowserLimits {
  /** In memory only: the interval between two queries need not outlive the process. */
  readonly lastStart?: number
  readonly blockedUntil: number
  readonly windowStartedAt: number
  readonly count: number
}

export function memoryCell<T>(initial: T): Cell<T> {
  let value = initial
  return {
    get: () => value,
    set(next) {
      value = next
    },
  }
}
