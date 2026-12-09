import { useCallback, useEffect, useRef, useState } from 'preact/hooks'

/** Matches `--t-exit` in tokens.css: how long the bar plays its exit before the shell hides it. */
export const EXIT_MS = 140

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

export interface BarMotion {
  /** True while the exit animation plays. */
  readonly closing: boolean
  /** Changes every time the bar is shown again, so the entrance replays. */
  readonly openKey: number
  /** Plays the exit, then hides. Hides at once when motion is reduced. */
  readonly requestHide: () => void
}

/**
 * The chat bar's window is hidden, not destroyed, so its entrance has to replay on every
 * show and its exit has to finish before the shell takes the window away.
 */
export function useBarMotion(hide: () => void): BarMotion {
  const [closing, setClosing] = useState(false)
  const [openKey, setOpenKey] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const requestHide = useCallback(() => {
    if (timer.current !== undefined) return
    if (prefersReducedMotion()) {
      hide()
      return
    }
    setClosing(true)
    timer.current = setTimeout(() => {
      timer.current = undefined
      hide()
    }, EXIT_MS)
  }, [hide])

  useEffect(() => {
    const onShow = (): void => {
      if (timer.current !== undefined) clearTimeout(timer.current)
      timer.current = undefined
      setClosing(false)
      setOpenKey((key) => key + 1)
    }
    window.addEventListener('focus', onShow)
    return () => {
      window.removeEventListener('focus', onShow)
      if (timer.current !== undefined) clearTimeout(timer.current)
    }
  }, [])

  return { closing, openKey, requestHide }
}
