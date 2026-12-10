import { useEffect, useRef } from 'preact/hooks'

/**
 * Calls `refresh` when the window regains focus or becomes visible again, and (with `pollMs`) on
 * a light timer while it is visible. A folder changed in Finder shows up without leaving the page.
 */
export function useRefreshOnFocus(refresh: () => void, active: boolean, pollMs?: number): void {
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => {
    if (!active) return undefined
    const run = (): void => {
      if (document.visibilityState !== 'hidden') latest.current()
    }
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    const timer = pollMs === undefined ? undefined : window.setInterval(run, pollMs)
    return () => {
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
      if (timer !== undefined) window.clearInterval(timer)
    }
  }, [active, pollMs])
}
