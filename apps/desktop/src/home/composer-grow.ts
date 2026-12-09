/** Size a textarea to its content, capped at `max` pixels. */
export function fitHeight(element: HTMLTextAreaElement, max: number): void {
  element.style.height = 'auto'
  element.style.height = `${String(Math.min(element.scrollHeight, max))}px`
}

type Observe = (element: Element, onWidth: (width: number) => void) => () => void

/** The real observer: report the element's content width whenever it changes. */
function observeWidth(element: Element, onWidth: (width: number) => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined
  const observer = new ResizeObserver((entries) => {
    const entry = entries[0]
    if (entry !== undefined) onWidth(entry.contentRect.width)
  })
  observer.observe(element)
  return () => {
    observer.disconnect()
  }
}

/**
 * Call `refit` whenever the element's width changes. A field measured while narrow
 * (for example while another page covered it) would otherwise keep a stale height.
 */
export function watchWidth(
  element: Element,
  refit: () => void,
  observe: Observe = observeWidth,
): () => void {
  let last: number | null = null
  return observe(element, (width) => {
    if (width === last) return
    last = width
    refit()
  })
}
