/** A growing list that any number of readers can iterate from the start, even after it ends. */
export interface EventFeed<T> {
  push(item: T): void
  end(): void
  readonly iterable: AsyncIterable<T>
}

export function createEventFeed<T>(): EventFeed<T> {
  let items: readonly T[] = []
  let ended = false
  let waiters: readonly (() => void)[] = []
  const wake = (): void => {
    const woken = waiters
    waiters = []
    for (const resolve of woken) resolve()
  }
  return {
    push: (item) => {
      items = [...items, item]
      wake()
    },
    end: () => {
      ended = true
      wake()
    },
    iterable: {
      [Symbol.asyncIterator]() {
        let index = 0
        return {
          async next(): Promise<IteratorResult<T>> {
            for (;;) {
              const item = items[index]
              if (index < items.length) {
                index += 1
                return { value: item as T, done: false }
              }
              if (ended) return { value: undefined, done: true }
              await new Promise<void>((resolve) => {
                waiters = [...waiters, resolve]
              })
            }
          },
        }
      },
    },
  }
}
