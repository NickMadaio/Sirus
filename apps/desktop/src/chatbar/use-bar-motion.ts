import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { CHATBAR_SHOWN_EVENT } from '../ui/bridge.js'

/** The exit finishes on `animationend`; this only covers a missing event (no animation ran). */
export const EXIT_FALLBACK_MS = 300
/** After hiding, the bar is made visible again once the window is surely gone. */
export const SETTLE_MS = 200

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

export interface BarMotion {
  /** True while the exit animation plays. */
  readonly closing: boolean
  /** Changes every time the shell shows the bar, so the entrance replays. */
  readonly openKey: number
  /** Plays the exit, then hides. Hides at once when motion is reduced. */
  readonly requestHide: () => void
  /** Call when the exit animation ends. */
  readonly onExitEnd: () => void
}

type Timer = ReturnType<typeof setTimeout> | undefined

/**
 * The chat bar's window is hidden, not destroyed, so its entrance must replay on every show
 * and its exit must finish before the shell takes the window away. "Shown" comes only from
 * the shell's event, never from DOM focus (the shell refocuses the input while it is open).
 * Once an exit starts nothing cancels the hide.
 */
export function useBarMotion(hide: () => void): BarMotion {
  const [closing, setClosing] = useState(false)
  const [openKey, setOpenKey] = useState(0)
  const exiting = useRef(false)
  const fallback = useRef<Timer>(undefined)
  const settle = useRef<Timer>(undefined)
  const hideRef = useRef(hide)
  hideRef.current = hide

  const finish = useCallback(() => {
    if (!exiting.current) return
    exiting.current = false
    clearTimeout(fallback.current)
    fallback.current = undefined
    hideRef.current()
    settle.current = setTimeout(() => {
      settle.current = undefined
      setClosing(false)
    }, SETTLE_MS)
  }, [])

  const requestHide = useCallback(() => {
    if (exiting.current) return
    exiting.current = true
    if (prefersReducedMotion()) {
      finish()
      return
    }
    setClosing(true)
    fallback.current = setTimeout(finish, EXIT_FALLBACK_MS)
  }, [finish])

  useEffect(() => {
    const onShown = (): void => {
      if (!exiting.current) {
        clearTimeout(settle.current)
        settle.current = undefined
        setClosing(false)
      }
      setOpenKey((key) => key + 1)
    }
    window.addEventListener(CHATBAR_SHOWN_EVENT, onShown)
    return () => {
      window.removeEventListener(CHATBAR_SHOWN_EVENT, onShown)
      clearTimeout(settle.current)
      finish()
    }
  }, [finish])

  return { closing, openKey, requestHide, onExitEnd: finish }
}
