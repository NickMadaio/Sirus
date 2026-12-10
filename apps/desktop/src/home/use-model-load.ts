import { useCallback, useState } from 'preact/hooks'

export interface ModelLoadState {
  /** The model being loaded now, if any. */
  readonly loading: string | null
  /** Why the last load did not happen, in plain words; null when it did or none was tried. */
  readonly problem: string | null
  /** Start loading a model. Does nothing where there is no way to load. */
  readonly start: (name: string, confirmed?: boolean) => void
  readonly clearProblem: () => void
}

/**
 * One model load (or unload) at a time from the composer: what is busy, and why the last one failed.
 * `load` resolves null when the model is loaded, else the reason in plain words.
 */
export function useModelLoad(
  load: ((name: string, confirmed?: boolean) => Promise<string | null>) | undefined,
  /** What the action is called in the fallback message ("load", "unload"). */
  verb = 'load',
): ModelLoadState {
  const [loading, setLoading] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const start = useCallback(
    (name: string, confirmed?: boolean): void => {
      if (load === undefined) return
      setProblem(null)
      setLoading(name)
      const attempt = confirmed === undefined ? load(name) : load(name, confirmed)
      attempt
        .catch(() => `Could not ${verb} ${name}.`)
        .then((why) => {
          setProblem(why)
          setLoading((now) => (now === name ? null : now))
        })
        .catch(() => undefined)
    },
    [load, verb],
  )
  const clearProblem = useCallback(() => {
    setProblem(null)
  }, [])
  return { loading, problem, start, clearProblem }
}
