import type { OrchestratorInfo } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'
import type { Store } from '../state/store.js'
import { BLOCK_TEXT, blockOf } from './settings-sections/orchestrator-view.js'

export interface OrchestratorSwitch {
  /** The saved setting, or what "auto" gives (on when the decision model is installed and works). */
  readonly on: boolean
  /** Why the switch cannot be used right now; nothing when it can. */
  readonly note: string | undefined
  /** Save the switch as the setting (only that key, never a stale copy of the rest). */
  readonly save: (on: boolean) => void
}

/**
 * The + menu's orchestrator switch, for the home composer and the chat bar alike: it shows the
 * same state Settings does and saves the same way. `refreshOn` re-reads the core when it changes.
 */
export function useOrchestratorSwitch(store: Store, refreshOn?: unknown): OrchestratorSwitch {
  const [info, setInfo] = useState<OrchestratorInfo | null>(null)
  useEffect(() => {
    store.client.orchestrator().then(setInfo, () => undefined)
  }, [store, refreshOn, store.settings.value])
  const block = blockOf(info)
  return {
    on: store.settings.value?.orchestrator ?? info?.enabled ?? false,
    note: block === undefined ? undefined : BLOCK_TEXT[block],
    save: (on) => {
      void store.patchSettings({ orchestrator: on })
    },
  }
}
