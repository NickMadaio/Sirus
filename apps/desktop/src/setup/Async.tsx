import type { ComponentChildren } from 'preact'
import type { Loaded } from './use-async.js'

/** Shows a loading line or an error with a retry, and the content once it is ready. */
export function Async<T>({
  state,
  onRetry,
  children,
}: {
  readonly state: Loaded<T>
  readonly onRetry: () => void
  readonly children: (data: T) => ComponentChildren
}) {
  if (state.status === 'loading') return <p class="setup-note">Looking…</p>
  if (state.status === 'error') {
    return (
      <div class="setup-error" role="alert">
        <p>{state.message}</p>
        <button type="button" class="pill pill-quiet" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  }
  return <>{children(state.data)}</>
}
