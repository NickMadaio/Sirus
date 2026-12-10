import type { AppClient, DetectedRuntime, SetupModel, SetupModels } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Async } from './Async.js'
import { BuiltinRow } from './BuiltinRow.js'
import { DOWNLOAD_NOTE, PROBE_NOTE } from './copy.js'
import { StarterSetView } from './StarterSetView.js'
import { messageOf, useAsync } from './use-async.js'

const POLL_MS = 1500
const GB = 1024 ** 3

const sizeText = (bytes: number): string => `${(bytes / GB).toFixed(1)} GB`

function RuntimeRow({
  runtime,
  onUse,
}: {
  readonly runtime: DetectedRuntime
  readonly onUse: (kind: DetectedRuntime['kind']) => void
}) {
  const detail = [
    runtime.version === undefined ? undefined : `version ${runtime.version}`,
    runtime.modelCount === undefined ? undefined : `${String(runtime.modelCount)} models`,
  ].filter((part): part is string => part !== undefined)
  return (
    <li class="setup-row">
      <span class={`dot ${runtime.reachable ? 'dot-ok' : 'dot-off'}`} aria-hidden="true" />
      <span class="setup-row-main">
        <strong>{runtime.name}</strong>
        <small>
          {runtime.reachable ? 'Found' : 'Not found'} at {runtime.baseUrl}
          {detail.length > 0 ? ` · ${detail.join(' · ')}` : ''}
        </small>
      </span>
      {runtime.selected && runtime.reachable && <span class="setup-tag">In use</span>}
      {runtime.reachable && !runtime.selected && (
        <button
          type="button"
          class="pill pill-quiet"
          onClick={() => {
            onUse(runtime.kind)
          }}
        >
          Use this
        </button>
      )}
    </li>
  )
}

function probeText(model: SetupModel): string {
  if (model.probe === 'probed' && model.profile !== undefined) {
    return `Probed: ${model.profile.callMode} calls, ${model.profile.tier} tier`
  }
  if (model.probe === 'running') return `Probing… ${model.probeMessage ?? ''}`.trim()
  if (model.probe === 'failed') return `Probe failed: ${model.probeMessage ?? 'unknown error'}`
  return model.loaded ? 'Loaded, not probed yet' : 'Not loaded'
}

function ModelRow({
  model,
  onProbe,
}: {
  readonly model: SetupModel
  readonly onProbe: (name: string) => void
}) {
  const canProbe = !model.embedding && (model.probe === 'idle' || model.probe === 'failed')
  return (
    <li class="setup-row">
      <span class={`dot ${model.loaded ? 'dot-ok' : 'dot-off'}`} aria-hidden="true" />
      <span class="setup-row-main">
        <strong>{model.name}</strong>
        <small>
          {sizeText(model.sizeBytes)} · {model.embedding ? 'embedding model' : probeText(model)}
        </small>
      </span>
      {canProbe && (
        <button
          type="button"
          class="pill pill-quiet"
          onClick={() => {
            onProbe(model.name)
          }}
        >
          Probe
        </button>
      )}
    </li>
  )
}

function Consent({
  message,
  onYes,
  onNo,
}: {
  readonly message: string
  readonly onYes: () => void
  readonly onNo: () => void
}) {
  return (
    <div class="setup-ask" role="group" aria-label="Load a model to probe it?">
      <p>{message}</p>
      <div class="setup-actions">
        <button type="button" class="pill pill-accent" onClick={onYes}>
          Load it and probe
        </button>
        <button type="button" class="pill pill-quiet" onClick={onNo}>
          Not now
        </button>
      </div>
    </div>
  )
}

type Ask = { readonly model: string; readonly message: string } | null

/** Re-reads the model list while a probe runs. */
function usePolling(active: boolean, reload: () => void): void {
  const again = useRef(reload)
  again.current = reload
  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => {
      again.current()
    }, POLL_MS)
    return () => {
      clearInterval(id)
    }
  }, [active])
}

function Body({
  client,
  data,
  reload,
}: {
  readonly client: AppClient
  readonly data: SetupModels
  readonly reload: () => void
}) {
  const [ask, setAsk] = useState<Ask>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const started = useRef(false)
  usePolling(data.probing, reload)

  // Probe what is already loaded, once. This never loads another model.
  useEffect(() => {
    if (started.current || data.models.length === 0) return
    started.current = true
    client.setup.probe().then(reload, () => undefined)
  }, [client, data.models.length, reload])

  const probe = (model: string, allowLoad: boolean): void => {
    setProblem(null)
    client.setup.probe({ model, allowLoad }).then(
      (result) => {
        if (result.status === 'needs_consent') setAsk({ model, message: result.message })
        else if (result.status === 'refused') setProblem(result.message)
        else setAsk(null)
        reload()
      },
      (error: unknown) => {
        setProblem(messageOf(error))
      },
    )
  }
  const use = (kind: DetectedRuntime['kind']): void => {
    client.setup.useRuntime(kind).then(reload, (error: unknown) => {
      setProblem(messageOf(error))
    })
  }

  return (
    <>
      <h3 class="setup-h">Runtimes</h3>
      <ul class="setup-list">
        {data.runtimes.map((runtime) => (
          <RuntimeRow key={runtime.kind} runtime={runtime} onUse={use} />
        ))}
      </ul>
      {data.install !== undefined && (
        <div class="setup-ask">
          <p>
            No model runtime answered. Install <strong>{data.install.name}</strong> to run models on
            this computer:
          </p>
          <ol class="setup-steps">
            {data.install.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <a class="pill pill-accent" href={data.install.url} target="_blank" rel="noreferrer">
            Open {data.install.url.replace('https://', '')}
          </a>
        </div>
      )}
      {data.install === undefined && data.builtin !== undefined && (
        <>
          <h3 class="setup-h">SIRUS's own model</h3>
          <ul class="setup-list">
            <BuiltinRow client={client} builtin={data.builtin} reload={reload} />
          </ul>
        </>
      )}
      {data.models.length > 0 && (
        <>
          <h3 class="setup-h">Installed models</h3>
          <ul class="setup-list">
            {data.models.map((model) => (
              <ModelRow
                key={model.name}
                model={model}
                onProbe={(name) => {
                  probe(name, false)
                }}
              />
            ))}
          </ul>
          <p class="setup-note">{PROBE_NOTE}</p>
        </>
      )}
      {ask !== null && (
        <Consent
          message={ask.message}
          onYes={() => {
            probe(ask.model, true)
          }}
          onNo={() => {
            setAsk(null)
          }}
        />
      )}
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
      {data.starterSet !== undefined && (
        <>
          <StarterSetView set={data.starterSet} />
          <p class="setup-note">{DOWNLOAD_NOTE}</p>
        </>
      )}
      <button type="button" class="pill pill-quiet" onClick={reload}>
        Check again
      </button>
    </>
  )
}

/** Step 1: find a runtime, list its models, probe the loaded ones. */
export function ModelsStep({ client }: { readonly client: AppClient }) {
  const { state, reload } = useAsync(() => client.setup.models())
  return (
    <Async state={state} onRetry={reload}>
      {(data) => <Body client={client} data={data} reload={reload} />}
    </Async>
  )
}
