import type { MemoryModel, ModelSummary } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { formatBytes, formatContext } from '../../state/selectors.js'
import { fitHint, orderLoaded, ownerLabel } from '../memory-view.js'
import { failureText, isNeedsConfirm } from '../../state/unload-result.js'
import { useUnloadFlow, type UnloadFlow } from '../use-unload-flow.js'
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
  flow,
}: {
  readonly model: MemoryModel
  readonly busy: boolean
  readonly flow: UnloadFlow
}) {
  const owned = model.owner === 'sirus'
  return (
    <li
      class="ld-row"
      onContextMenu={(event) => {
        flow.openMenu(event, model.name, owned)
      }}
    >
      <span class="led led-on" aria-hidden="true" />
      <span class="ld-main">
        <strong>{model.name}</strong>
        <span class="ld-meta">
          <span class="ld-chip">{formatContext(model.contextLength)}</span>
          <span class="ld-chip">{formatBytes(model.sizeBytes)}</span>
          <span class={`ld-owner ld-owner-${model.owner}`}>{ownerLabel(model.owner)}</span>
        </span>
      </span>
      <button
        type="button"
        class="pill pill-quiet"
        disabled={busy}
        onClick={(event) => {
          flow.request({
            names: [model.name],
            allOwned: owned,
            at: flow.pointOf(event.currentTarget),
          })
        }}
      >
        {busy ? 'Unloading…' : 'Unload'}
      </button>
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
 * loaded them (Unload on each; another app's asks first), and the installed ones with a Load button. A model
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

  // A ref, not the state: a second click in the same tick must not start a second action.
  const working = useRef(false)
  const flow = useUnloadFlow((names, confirmed) => void unloadMany(names, confirmed), {
    busy: busy !== null,
  })

  const finish = async (): Promise<void> => {
    // Ask again so the list shows what is really in memory now.
    await api.refresh()
    working.current = false
    setBusy(null)
  }
  const run = async (name: string, action: 'load' | 'unload', confirmed = false): Promise<void> => {
    if (working.current) return
    working.current = true
    setBusy({ name, action })
    setProblem(null)
    const result = await (action === 'load' ? api.load(name) : api.unload(name, confirmed))
    // Another app loaded it after the list was drawn: ask, instead of failing.
    if (isNeedsConfirm(result)) flow.reask(name)
    setProblem(isNeedsConfirm(result) ? null : result)
    await finish()
  }
  // The named models, one after another. `confirmed` is the user's yes for another app's.
  const unloadMany = async (names: readonly string[], confirmed: boolean): Promise<void> => {
    if (names.length === 1 && names[0] !== undefined) return run(names[0], 'unload', confirmed)
    if (working.current) return
    working.current = true
    setBusy({ name: '', action: 'unload-all' })
    setProblem(null)
    const failures: string[] = []
    for (const name of names) {
      const failure = failureText(await api.unload(name, confirmed))
      if (failure !== null) failures.push(`${name}: ${failure}`)
    }
    setProblem(failures.length === 0 ? null : failures.join(' '))
    await finish()
  }
  const { memory } = api
  const loaded = orderLoaded(memory?.loaded ?? [])
  const mine = loaded.filter((model) => model.owner === 'sirus')
  const idle = models.filter((model) => !model.loaded && !model.capabilities.embedding)
  return (
    <SettingsCard
      title="Loaded now"
      blurb="Models in memory. Unload any of them, by the button or a right-click. SIRUS asks first for one another app loaded."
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
              {loaded.map((model) => (
                <LoadedRow
                  key={model.name}
                  model={model}
                  busy={busy?.name === model.name}
                  flow={flow}
                />
              ))}
            </ul>
          )}
          <div class="ld-bulk">
            {mine.length > 0 && (
              <button
                type="button"
                class="pill pill-quiet"
                disabled={busy !== null}
                onClick={() => {
                  flow.request({ names: mine.map((model) => model.name), allOwned: true })
                }}
              >
                {busy?.action === 'unload-all' ? 'Unloading…' : 'Unload all SIRUS models'}
              </button>
            )}
            {loaded.length > mine.length && (
              <button
                type="button"
                class="pill pill-quiet"
                disabled={busy !== null}
                onClick={(event) => {
                  flow.request({
                    names: loaded.map((model) => model.name),
                    allOwned: false,
                    every: true,
                    at: flow.pointOf(event.currentTarget),
                  })
                }}
              >
                Unload every model
              </button>
            )}
          </div>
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
      {flow.view}
    </SettingsCard>
  )
}
