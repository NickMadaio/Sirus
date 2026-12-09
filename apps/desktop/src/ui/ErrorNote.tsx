import { errorHint, errorTitle } from './error-hint.js'

interface Props {
  readonly message: string
  readonly code?: string
  readonly recoverable?: boolean
}

/**
 * A failed turn (it has a code) is a compact card: title, one hint, the raw message behind
 * Details. Anything else is a plain one-line message.
 */
export function ErrorNote({ message, code, recoverable }: Props) {
  if (code === undefined) {
    return (
      <div class="error-note" role="alert">
        <p class="error-message">{message}</p>
      </div>
    )
  }
  return (
    <div class="error-note error-card" role="alert">
      <span class="error-icon" aria-hidden="true">
        !
      </span>
      <div class="error-body">
        <p class="error-title">{errorTitle(code)}</p>
        <p class="error-hint">{errorHint(code, recoverable)}</p>
        {message !== '' && (
          <details class="error-details">
            <summary>Details</summary>
            <pre>{message}</pre>
          </details>
        )}
      </div>
    </div>
  )
}
