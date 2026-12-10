import type { AppClient, OrchestratorOffer, PullInfo } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { getLabel } from '../home/settings-sections/orchestrator-view.js'
import { watchPull } from './builtin-flow.js'
import { PullProgress } from './PullProgress.js'

const POLL_MS = 700

interface Props {
  readonly client: Pick<AppClient, 'pullModel' | 'pullInfo' | 'cancelPull'>
  readonly offer: OrchestratorOffer
  readonly reload: () => void
}

/**
 * SIRUS's orchestrator: the small decision model that routes each request. "Get it" is the one
 * click that downloads it; nothing is downloaded before.
 */
export function OrchestratorRow({ client, offer, reload }: Props) {
  const [pulling, setPulling] = useState<PullInfo | null | 'starting'>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const busy = pulling !== null

  const get = async (): Promise<void> => {
    setProblem(null)
    setPulling('starting')
    const failure = await watchPull(client, offer.name, {
      intervalMs: POLL_MS,
      onProgress: setPulling,
    })
    setPulling(null)
    setProblem(failure)
    reload()
  }

  return (
    <li class="setup-row builtin-row">
      <span class={`dot ${offer.installed ? 'dot-ok' : 'dot-off'}`} aria-hidden="true" />
      <span class="setup-row-main">
        <strong>SIRUS's orchestrator ({offer.name})</strong>
        <small>
          A small model that reads each request and picks the skill and the model for it
        </small>
        {busy && <PullProgress info={pulling === 'starting' ? null : pulling} />}
        {busy && (
          <button
            type="button"
            class="pill pill-quiet"
            onClick={() => void client.cancelPull().catch(() => undefined)}
          >
            Cancel
          </button>
        )}
        {problem !== null && (
          <small class="ld-problem" role="alert">
            {problem}
          </small>
        )}
      </span>
      {offer.installed && <span class="setup-tag">Ready</span>}
      {!offer.installed && (
        <button type="button" class="pill pill-accent" disabled={busy} onClick={() => void get()}>
          {busy
            ? 'Getting…'
            : getLabel({ ...offer, enabled: true, supported: true, model: offer.name })}
        </button>
      )}
    </li>
  )
}
