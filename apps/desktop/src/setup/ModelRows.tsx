import type { SetupModel } from '@sirus/app-api'
import type { ProbeControl, ProbeFeedback } from './use-probe.js'

const GB = 1024 ** 3
const sizeText = (bytes: number): string => `${(bytes / GB).toFixed(1)} GB`

function probeText(model: SetupModel): string {
  if (model.probe === 'probed' && model.profile !== undefined) {
    return `Probed: ${model.profile.callMode} calls, ${model.profile.tier} tier`
  }
  if (model.probe === 'running') return `Probing… ${model.probeMessage ?? ''}`.trim()
  if (model.probe === 'failed') return `Probe failed: ${model.probeMessage ?? 'unknown error'}`
  return model.loaded ? 'Loaded, not probed yet' : 'Not loaded'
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

function Feedback({
  value,
  model,
  control,
}: {
  readonly value: ProbeFeedback
  readonly model: string
  readonly control: ProbeControl
}) {
  switch (value.kind) {
    case 'working':
      return (
        <p class="setup-note" role="status">
          {value.loading ? 'Probing… loading the model first. This can take a minute.' : 'Probing…'}
        </p>
      )
    case 'ask':
      return (
        <Consent
          message={value.message}
          onYes={() => {
            control.probe(model, true)
          }}
          onNo={() => {
            control.dismiss(model)
          }}
        />
      )
    case 'note':
      return (
        <p class="setup-ok" role="status">
          {value.message}
        </p>
      )
    case 'error':
      return (
        <p class="setup-problem" role="alert">
          {value.message}
        </p>
      )
  }
}

/** One installed model: its state, a Probe button that answers at once, and what came back. */
export function ModelRow({
  model,
  control,
}: {
  readonly model: SetupModel
  readonly control: ProbeControl
}) {
  const feedback = control.feedbackFor(model.name)
  const working = feedback?.kind === 'working'
  const running = model.probe === 'running'
  const canProbe = !model.embedding && (model.probe === 'idle' || model.probe === 'failed')
  return (
    <li class="setup-row setup-row-stack">
      <div class="setup-row-line">
        <span class={`dot ${model.loaded ? 'dot-ok' : 'dot-off'}`} aria-hidden="true" />
        <span class="setup-row-main">
          <strong>{model.name}</strong>
          <small>
            {sizeText(model.sizeBytes)} · {model.embedding ? 'embedding model' : probeText(model)}
          </small>
        </span>
        {(canProbe || working || running) && feedback?.kind !== 'ask' && (
          <button
            type="button"
            class="pill pill-quiet"
            disabled={working || running}
            onClick={() => {
              control.probe(model.name, false)
            }}
          >
            {working || running ? 'Probing…' : 'Probe'}
          </button>
        )}
      </div>
      {feedback !== undefined && <Feedback value={feedback} model={model.name} control={control} />}
    </li>
  )
}
