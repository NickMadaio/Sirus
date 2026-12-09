import { useEffect, useRef } from 'preact/hooks'
import type { RefObject } from 'preact'

/** A key field that is recording a shortcut marks itself, and Escape stays with it. */
export const KEY_CAPTURE_ATTR = 'data-key-capture'

const capturing = (event: KeyboardEvent): boolean =>
  event.defaultPrevented ||
  (event.target instanceof Element && event.target.closest(`[${KEY_CAPTURE_ATTR}]`) !== null)

/** Escape, heard once for the page's whole life; `onEscape` may change on every render. */
export function useEscape(onEscape: () => void): void {
  const latest = useRef(onEscape)
  latest.current = onEscape
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !capturing(event)) latest.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [])
}

/** While the page is open, everything beside it in the document cannot be focused or clicked. */
export function useInertSiblings(page: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const parent = page.current?.parentElement
    if (parent === null || parent === undefined) return
    const marked = [...parent.children].filter(
      (el) => el !== page.current && !el.hasAttribute('inert'),
    )
    for (const el of marked) el.setAttribute('inert', '')
    return () => {
      for (const el of marked) el.removeAttribute('inert')
    }
  }, [])
}
