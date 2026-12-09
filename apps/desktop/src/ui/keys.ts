const IME_KEY_CODE = 229

export type KeyIntent = 'send' | 'hide' | 'none'

interface KeyLike {
  readonly key: string
  readonly shiftKey: boolean
  readonly isComposing?: boolean
  /** 229 is what WKWebView reports for the Enter that commits an IME composition. */
  readonly keyCode?: number
}

/**
 * Enter sends, Shift+Enter makes a new line, Esc hides (chat bar).
 * Enter during IME composition belongs to the input method, so it never sends.
 */
export function keyIntent(event: KeyLike): KeyIntent {
  if (event.key === 'Escape') return 'hide'
  if (
    event.key === 'Enter' &&
    !event.shiftKey &&
    event.isComposing !== true &&
    event.keyCode !== IME_KEY_CODE
  )
    return 'send'
  return 'none'
}
