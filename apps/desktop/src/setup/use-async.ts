import { useCallback, useEffect, useState } from 'preact/hooks'

export type Loaded<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly data: T }

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

/** Load once on mount, and again on `reload`. A stale answer never overwrites a newer one. */
export function useAsync<T>(load: () => Promise<T>): {
  readonly state: Loaded<T>
  readonly reload: () => void
} {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let current = true
    load().then(
      (data) => {
        if (current) setState({ status: 'ready', data })
      },
      (error: unknown) => {
        if (current) setState({ status: 'error', message: messageOf(error) })
      },
    )
    return () => {
      current = false
    }
    // `load` is a fresh closure each render; only `tick` starts a new load.
  }, [tick])
  const reload = useCallback(() => {
    setTick((value) => value + 1)
  }, [])
  return { state, reload }
}
