/** True when nothing is looking at the window: hidden, or without focus. */
export function shouldPause(doc: Pick<Document, 'hidden' | 'hasFocus'>): boolean {
  return doc.hidden || !doc.hasFocus()
}

/**
 * Keep `data-paused` on the root in step with the window, so the CSS can pause the looping (ambient) animations
 * while it is hidden or unfocused. Returns the function that stops listening.
 */
export function watchPaused(doc: Document = document, win: Window = window): () => void {
  const sync = (): void => {
    if (shouldPause(doc)) doc.documentElement.setAttribute('data-paused', '')
    else doc.documentElement.removeAttribute('data-paused')
  }
  sync()
  doc.addEventListener('visibilitychange', sync)
  win.addEventListener('focus', sync)
  win.addEventListener('blur', sync)
  return () => {
    doc.removeEventListener('visibilitychange', sync)
    win.removeEventListener('focus', sync)
    win.removeEventListener('blur', sync)
  }
}
