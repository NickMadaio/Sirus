import type { ScreenAccess } from '@sirus/app-api'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { bridge } from '../ui/bridge.js'
import { useRefreshOnFocus } from './use-refresh-on-focus.js'

/** How often the open page asks again, so the status flips soon after the switch is turned on. */
export const SCREEN_POLL_MS = 3000

/** The settings page sends this once it has asked macOS for Screen Recording. */
export const SCREEN_REQUESTED_EVENT = 'sirus:screen-access-requested'

export const SCREEN_HINT =
  'Turn on "SIRUS Helper" under Privacy & Security › Screen & System Audio Recording. If you just rebuilt SIRUS, you may need to turn it off and on again.'

/** The one line the row shows for an answer (null while there is none yet). */
export function screenStatusLabel(access: ScreenAccess | null): string {
  if (access === null) return 'Screen Recording: checking…'
  if (access.status === 'allowed') return 'Screen Recording: allowed'
  if (access.status === 'not_granted') return 'Screen Recording: not yet'
  return 'Screen Recording: unknown'
}

interface Props {
  readonly access: () => Promise<ScreenAccess>
}

/** The screen permission as the core's helper sees it, with a button to the right settings pane. */
export function ScreenAccessRow({ access }: Props) {
  const [state, setState] = useState<ScreenAccess | null>(null)
  const latest = useRef(access)
  latest.current = access
  const refresh = useCallback((): void => {
    latest.current().then(setState, () => {
      setState({ status: 'unavailable', detail: 'SIRUS could not check.' })
    })
  }, [])
  useEffect(refresh, [refresh])
  useRefreshOnFocus(refresh, true, SCREEN_POLL_MS)
  useEffect(() => {
    window.addEventListener(SCREEN_REQUESTED_EVENT, refresh)
    return () => {
      window.removeEventListener(SCREEN_REQUESTED_EVENT, refresh)
    }
  }, [refresh])
  const open = bridge().openScreenSettings
  const allowed = state?.status === 'allowed'
  return (
    <div class="s-screen" role="status">
      <p class="s-dim">{screenStatusLabel(state)}</p>
      {state?.status === 'unavailable' && state.detail !== undefined && (
        <p class="s-dim">{state.detail} Save your changes, then check again.</p>
      )}
      {!allowed && <p class="s-dim">{SCREEN_HINT}</p>}
      {!allowed && open !== undefined && (
        <button
          type="button"
          class="pill pill-quiet"
          onClick={() => {
            void open().catch(() => undefined)
          }}
        >
          Open Screen Recording settings
        </button>
      )}
    </div>
  )
}
