import { errorHint } from './error-hint.js'

interface Props {
  readonly message: string
  readonly code?: string
  readonly recoverable?: boolean
}

/** What went wrong, then one line on what to do about it. */
export function ErrorNote({ message, code, recoverable }: Props) {
  return (
    <div class="error-note" role="alert">
      <p class="error-message">{message}</p>
      <p class="error-hint">{errorHint(code, recoverable)}</p>
    </div>
  )
}
