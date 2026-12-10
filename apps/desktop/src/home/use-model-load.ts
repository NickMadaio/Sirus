import { useCallback, useRef, useState } from 'preact/hooks'
import { failureText, isNeedsConfirm, type UnloadResult } from '../state/unload-result.js'

export interface ModelLoadState {
  /** The model being loaded now, if any. */
  readonly loading: string | null
  /** Why the last load did not happen, in plain words; null when it did or none was tried. */
  readonly problem: string | null
  /** A model the core wants the user to confirm unloading (another app loaded it); else null. */
  readonly confirmFor: string | null
  /** Start loading a model. Does nothing where there is no way to load, or one is under way. */
  readonly start: (name: string, confirmed?: boolean) => void
  readonly clearProblem: () => void
  /** The question for `confirmFor` was shown. */
  readonly clearConfirm: () => void
}

/**
 * One model load (or unload) at a time from the composer: what is busy, and why the last one failed.
 * `load` resolves null when the model is loaded, else the reason in plain words.
 */
export function useModelLoad(
  load: ((name: string, confirmed?: boolean) => Promise<UnloadResult>) | undefined,
  /** What the action is called in the fallback message ("load", "unload"). */
  verb = 'load',
): ModelLoadState {
  const [loading, setLoading] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [confirmFor, setConfirmFor] = useState<string | null>(null)
  const running = useRef(false)
  const start = useCallback(
    (name: string, confirmed?: boolean): void => {
      if (load === undefined || running.current) return
      running.current = true
      setProblem(null)
      setLoading(name)
      const attempt = confirmed === undefined ? load(name) : load(name, confirmed)
      attempt
        .catch(() => `Could not ${verb} ${name}.`)
        .then((result) => {
          if (isNeedsConfirm(result)) setConfirmFor(name)
          setProblem(isNeedsConfirm(result) ? null : failureText(result))
          setLoading((now) => (now === name ? null : now))
        })
        .catch(() => undefined)
        .finally(() => {
          running.current = false
        })
    },
    [load, verb],
  )
  const clearProblem = useCallback(() => {
    setProblem(null)
  }, [])
  const clearConfirm = useCallback(() => {
    setConfirmFor(null)
  }, [])
  return { loading, problem, confirmFor, start, clearProblem, clearConfirm }
}
