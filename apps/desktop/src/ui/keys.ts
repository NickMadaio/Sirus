export type KeyIntent = 'send' | 'hide' | 'none'

interface KeyLike {
  readonly key: string
  readonly shiftKey: boolean
  readonly isComposing?: boolean
}

/**
 * Enter sends, Shift+Enter makes a new line, Esc hides (chat bar).
 * Enter during IME composition belongs to the input method, so it never sends.
 */
export function keyIntent(event: KeyLike): KeyIntent {
  if (event.key === 'Escape') return 'hide'
  if (event.key === 'Enter' && !event.shiftKey && event.isComposing !== true) return 'send'
  return 'none'
}
