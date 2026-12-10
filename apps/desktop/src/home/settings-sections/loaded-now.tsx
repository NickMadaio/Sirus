import type { MemoryModel, ModelSummary } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { formatBytes, formatContext } from '../../state/selectors.js'
import { canUnload, fitHint, ownerLabel } from '../memory-view.js'
import { SettingsCard } from '../settings-parts.js'
import { MemoryBar } from './memory-bar.js'
import type { ModelsApi } from './types.js'

const REFRESH_MS = 5000

interface Props {
  readonly api: ModelsApi
  readonly models: readonly ModelSummary[]
}

interface Busy {
  readonly name: string
  readonly action: 'load' | 'unload' | 'unload-all'
}

function LoadedRow({
  model,
  busy,
  onUnload,
}: {
  readonly model: MemoryModel
  readonly busy: boolean
  readonly onUnload: () => void
}) {
  return (
    <li class="ld-row">
      <span class="led led-on" aria-hidden="true" />
      <span class="ld-main">
        <strong>{model.name}</strong>
        <span class="ld-meta">
          <span class="ld-chip">{formatContext(model.contextLength)}</span>
          <span class="ld-chip">{formatBytes(model.sizeBytes)}</span>
          <span class={`ld-owner ld-owner-${model.owner}`}>{ownerLabel(model.owner)}</span>
        </span>
      </span>
      {canUnload(model.owner) && (
        <button type="button" class="pill pill-quiet" disabled={busy} onClick={onUnload}>
          {busy ? 'Unloading…' : 'Unload'}
        </button>
      )}
    </li>
  )
}

function InstalledRow({
  model,
  busy,
  onLoad,
}: {
  readonly model: ModelSummary
  readonly busy: boolean
  readonly onLoad: () => void
}) {
  const hint = fitHint(model)
  const blocked = hint?.fits === false
  return (
    <li class="ld-row">
      <span class="led" aria-hidden="true" />
      <span class="ld-main">
        <strong>{model.name}</strong>
        <small class={blocked ? 'ld-wont' : undefined}>{hint?.text ?? ''}</small>
      </span>
      <button
        type="button"
        class="pill pill-quiet"
        disabled={busy || blocked}
        aria-label={blocked ? `${model.name} won't fit in memory right now` : `Load ${model.name}`}
        onClick={onLoad}
      >
        {busy ? 'Loading…' : blocked ? "Won't fit" : 'Load'}
      </button>
    </li>
  )
}

/**
 * What is in memory now and what SIRUS could load: a memory bar, the loaded models with who
 * loaded them (Unload only for SIRUS's own), and the installed ones with a Load button. A model
 * that would not fit says so instead of offering to load.
 */
export function LoadedNow({ api, models }: Props) {
  const [busy, setBusy] = useState<Busy | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // The caller makes a new `refresh` on every render; the timer must not restart with it.
  const refresh = useRef(api.refresh)
  refresh.current = api.refresh
  useEffect(() => {
    void refresh.current()
    const id = setInterval(() => {
      void refresh.current()
    }, REFRESH_MS)
    return () => {
      clearInterval(id)
    }
  }, [])

  const run = async (name: string, action: 'load' | 'unload'): Promise<void> => {
    setBusy({ name, action })
    setProblem(null)
    const failure = await (action === 'load' ? api.load(name) : api.unload(name))
    setProblem(failure)
    // Ask again so the list shows what is really in memory now.
    await api.refresh()
    setBusy(null)
  }
  // Every model SIRUS loaded, one after another; another app's models are never in the list.
  const unloadAll = async (names: readonly string[]): Promise<void> => {
    setBusy({ name: '', action: 'unload-all' })
    setProblem(null)
    const failures: string[] = []
    for (const name of names) {
      const failure = await api.unload(name)
      if (failure !== null) failures.push(`${name}: ${failure}`)
    }
    setProblem(failures.length === 0 ? null : failures.join(' '))
    await api.refresh()
    setBusy(null)
  }
  const { memory } = api
  const mine = (memory?.loaded ?? []).filter((model) => canUnload(model.owner))
  const idle = models.filter((model) => !model.loaded && !model.capabilities.embedding)
  return (
    <SettingsCard
      title="Loaded now"
      blurb="Models in memory. SIRUS only unloads the ones it loaded itself."
    >
      {memory === null ? (
        <p class="s-blurb">Checking memory…</p>
      ) : (
        <>
          <MemoryBar memory={memory} />
          {memory.loaded.length === 0 ? (
            <p class="s-blurb">Nothing is loaded right now.</p>
          ) : (
            <ul class="ld-list" aria-label="Loaded models">
              {memory.loaded.map((model) => (
                <LoadedRow
                  key={model.name}
                  model={model}
                  busy={busy?.name === model.name}
                  onUnload={() => void run(model.name, 'unload')}
                />
              ))}
            </ul>
          )}
          {mine.length > 0 && (
            <button
              type="button"
              class="pill pill-quiet"
              disabled={busy !== null}
              onClick={() => void unloadAll(mine.map((model) => model.name))}
            >
              {busy?.action === 'unload-all' ? 'Unloading…' : 'Unload all SIRUS models'}
            </button>
          )}
        </>
      )}
      {problem !== null && (
        <p class="ld-problem" role="alert">
          {problem}
        </p>
      )}
      {idle.length > 0 && (
        <>
          <h4 class="ld-heading">Installed, not loaded</h4>
          <ul class="ld-list" aria-label="Installed models">
            {idle.map((model) => (
              <InstalledRow
                key={model.name}
                model={model}
                busy={busy?.name === model.name}
                onLoad={() => void run(model.name, 'load')}
              />
            ))}
          </ul>
        </>
      )}
    </SettingsCard>
  )
}
