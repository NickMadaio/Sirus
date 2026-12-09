import type { SkillInfo } from '@sirus/app-api'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import type { SkillsApi } from './settings-sections/types.js'

export type SkillsState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly skills: readonly SkillInfo[] }

/** The skills the settings page lists: loaded once, and again on `reload`. */
export function useSkillsSource(api: SkillsApi | undefined) {
  const [state, setState] = useState<SkillsState>({ status: 'loading' })
  const latest = useRef(0)
  const current = useRef(api)
  current.current = api
  const present = api !== undefined
  const reload = useCallback((): void => {
    const source = current.current
    if (source === undefined) return
    latest.current += 1
    const mine = latest.current
    source.list().then(
      (skills) => {
        if (mine === latest.current) setState({ status: 'ready', skills })
      },
      () => {
        if (mine === latest.current) setState({ status: 'error' })
      },
    )
  }, [present])
  useEffect(() => {
    setState({ status: 'loading' })
    reload()
  }, [reload])
  return { state, reload }
}
