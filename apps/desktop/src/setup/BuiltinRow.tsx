import type { AppClient, BuiltinModelInfo, PullInfo } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { formatBytes } from '../state/selectors.js'
import { getBuiltin, loadBuiltin, phaseOf, sizeNote } from './builtin-flow.js'

const POLL_MS = 700

interface Props {
  readonly client: Pick<AppClient, 'pullModel' | 'pullInfo' | 'loadModel' | 'cancelPull'>
  readonly builtin: BuiltinModelInfo
  readonly reload: () => void
}

function Progress({ info }: { readonly info: PullInfo | null }) {
  const total = info?.totalBytes ?? 0
  const done = info?.completedBytes ?? 0
  const fraction = total > 0 ? Math.min(1, done / total) : null
  return (
    <div class="dl-progress">
      <div
        class="dl-bar"
        role="progressbar"
        aria-label="Download progress"
        aria-valuemin={0}
        aria-valuemax={100}
        {...(fraction === null ? {} : { 'aria-valuenow': Math.round(fraction * 100) })}
      >
        <span
          class={fraction === null ? 'dl-fill dl-fill-wait' : 'dl-fill'}
          style={{ width: fraction === null ? '35%' : `${String(Math.round(fraction * 100))}%` }}
        />
      </div>
      <div class="dl-line">
        <small class="dl-text" role="status">
          {fraction === null
            ? (info?.step ?? 'Starting…')
            : `${formatBytes(done)} of ${formatBytes(total)}`}
        </small>
        {fraction !== null && (
          <small class="dl-pct">{`${String(Math.round(fraction * 100))}%`}</small>
        )}
      </div>
    </div>
  )
}

/**
 * SIRUS's built-in model: the small model that runs the chat bar and routes requests. "Get it"
 * is the one click that downloads it; it is loaded afterwards only if it fits in memory.
 */
export function BuiltinRow({ client, builtin, reload }: Props) {
  const [pulling, setPulling] = useState<PullInfo | null | 'starting'>(null)
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const phase = phaseOf(builtin)

  const load = async (): Promise<void> => {
    setLoading(true)
    setProblem(await loadBuiltin(client, builtin))
    setLoading(false)
    reload()
  }
  const get = async (): Promise<void> => {
    setProblem(null)
    setPulling('starting')
    const failure = await getBuiltin(client, builtin, {
      intervalMs: POLL_MS,
      onProgress: setPulling,
    })
    setPulling(null)
    if (failure !== null) {
      setProblem(failure)
      reload()
      return
    }
    await load()
  }

  const busy = pulling !== null
  return (
    <li class="setup-row builtin-row">
      <span class={`dot ${phase.kind === 'ready' ? 'dot-ok' : 'dot-off'}`} aria-hidden="true" />
      <span class="setup-row-main">
        <strong>SIRUS's built-in model</strong>
        <small>
          {builtin.name} · {sizeNote(builtin)} · runs the chat bar and routes your requests
        </small>
        {busy && <Progress info={pulling === 'starting' ? null : pulling} />}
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
      {phase.kind === 'ready' && <span class="setup-tag">Ready</span>}
      {phase.kind === 'installed' && (
        <button
          type="button"
          class="pill pill-accent"
          disabled={loading}
          onClick={() => void load()}
        >
          {loading ? 'Loading…' : 'Load it'}
        </button>
      )}
      {phase.kind === 'missing' && (
        <button type="button" class="pill pill-accent" disabled={busy} onClick={() => void get()}>
          {busy ? 'Getting…' : `Get it (${sizeNote(builtin)})`}
        </button>
      )}
    </li>
  )
}
