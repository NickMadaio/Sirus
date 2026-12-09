import { errorHint } from './error-hint.js'

interface Props {
  readonly message: string
  readonly code?: string
  readonly recoverable?: boolean
}

/** What went wrong; for a failed turn (it has a code), one more line on what to do about it. */
export function ErrorNote({ message, code, recoverable }: Props) {
  return (
    <div class="error-note" role="alert">
      <p class="error-message">{message}</p>
      {code !== undefined && <p class="error-hint">{errorHint(code, recoverable)}</p>}
    </div>
  )
}
