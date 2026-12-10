import type { AppClient, OrchestratorInfo, OrchestratorTest, PullInfo } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'
import { watchPull } from '../../setup/builtin-flow.js'
import { PullProgress } from '../../setup/PullProgress.js'
import { ChipIcon } from '../../ui/icons-settings.js'
import { ChoiceCard, SettingsCard } from '../settings-parts.js'
import { getLabel, sizeLabel, statusOf, switchSub, testLine } from './orchestrator-view.js'
import type { SectionProps } from './types.js'

/** The settings without a chosen decision model: SIRUS's own pick applies. */
function withoutModel(draft: SectionProps['draft']): SectionProps['draft'] {
  return Object.fromEntries(
    Object.entries(draft).filter(([key]) => key !== 'decisionModel'),
  ) as SectionProps['draft']
}

const POLL_MS = 700

/** What the Orchestrator section needs from the core. */
export type OrchestratorApi = Pick<
  AppClient,
  'orchestrator' | 'testOrchestrator' | 'pullModel' | 'pullInfo' | 'cancelPull'
>

const STATUS_TEXT = {
  ready: 'Installed',
  missing: 'Not installed',
  unsupported: 'Needs Ollama',
  too_old: 'Needs Ollama 0.35+',
} as const

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'That did not work. Try again.'

function useOrchestratorInfo(api: OrchestratorApi) {
  const [info, setInfo] = useState<OrchestratorInfo | null>(null)
  const refresh = (): void => {
    api.orchestrator().then(setInfo, () => undefined)
  }
  useEffect(refresh, [api])
  return { info, refresh }
}

function ModelTile(props: {
  readonly api: OrchestratorApi
  readonly info: OrchestratorInfo
  readonly refresh: () => void
}) {
  const { api, info, refresh } = props
  const [pulling, setPulling] = useState<PullInfo | null | 'starting'>(null)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<OrchestratorTest | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const status = statusOf(info)
  const busy = pulling !== null

  const get = async (): Promise<void> => {
    setProblem(null)
    setPulling('starting')
    const failure = await watchPull(api, info.model, {
      intervalMs: POLL_MS,
      onProgress: setPulling,
    })
    setPulling(null)
    setProblem(failure)
    refresh()
  }
  const test = async (): Promise<void> => {
    setTesting(true)
    setResult(null)
    try {
      setResult(await api.testOrchestrator())
    } catch (error) {
      setResult({ ok: false, error: messageOf(error) })
    }
    setTesting(false)
  }

  return (
    <div class="tile perm-tile" data-status={status === 'ready' ? 'granted' : 'not_granted'}>
      <span class="tile-icon">
        <ChipIcon size={16} />
      </span>
      <span class="tile-text">
        <span class="tile-title">{info.model}</span>
        <span class="tile-sub">
          Reads each request and picks the skill and the model. Runs on your Mac only.
        </span>
        <span class="perm-status">{STATUS_TEXT[status]}</span>
        {info.note !== undefined && (
          <small class="ld-problem" role="note">
            {info.note}
          </small>
        )}
        {busy && <PullProgress info={pulling === 'starting' ? null : pulling} />}
        {result !== null && (
          <small class={result.ok ? 'tile-sub' : 'ld-problem'} role="status">
            {testLine(result)}
          </small>
        )}
        {problem !== null && (
          <small class="ld-problem" role="alert">
            {problem}
          </small>
        )}
      </span>
      <span class="perm-actions">
        {status === 'missing' && !busy && (
          <button type="button" class="pill pill-accent" onClick={() => void get()}>
            {getLabel(info)}
          </button>
        )}
        {busy && (
          <button
            type="button"
            class="pill pill-quiet"
            onClick={() => void api.cancelPull().catch(() => undefined)}
          >
            Cancel
          </button>
        )}
        {status === 'ready' && (
          <button
            type="button"
            class="pill pill-quiet"
            disabled={testing}
            onClick={() => void test()}
          >
            {testing ? 'Testing…' : 'Test'}
          </button>
        )}
      </span>
    </div>
  )
}

/** The models on offer: the first is the default, any other is the user's own choice. */
function ModelChoices(props: {
  readonly info: OrchestratorInfo
  readonly draft: SectionProps['draft']
  readonly onChange: SectionProps['onChange']
}) {
  const { info, draft, onChange } = props
  const [fallback, ...others] = info.choices ?? []
  if (fallback === undefined) return null
  const chosen = draft.decisionModel ?? fallback.name
  const pick = (name: string): void => {
    onChange(name === fallback.name ? withoutModel(draft) : { ...draft, decisionModel: name })
  }
  return (
    <div class="pill-grid" role="radiogroup" aria-label="Decision model">
      <ChoiceCard
        kind="radio"
        name="decision-model"
        checked={chosen === fallback.name}
        onChange={() => {
          pick(fallback.name)
        }}
        icon={<ChipIcon size={16} />}
        title={fallback.name}
        sub="Small and fast. The default on every Mac."
      />
      {others.map((choice) => (
        <ChoiceCard
          key={choice.name}
          kind="radio"
          name="decision-model"
          checked={chosen === choice.name}
          onChange={() => {
            pick(choice.name)
          }}
          icon={<ChipIcon size={16} />}
          title={choice.name}
          sub={`A little sharper, ${sizeLabel(choice.approxMb)}. Your choice only.`}
        />
      ))}
    </div>
  )
}

/**
 * The orchestrator: the on/off tile and the decision model that makes it work. The switch is the
 * `orchestrator` setting (the + menu in the composer reads the same one); until it is set, it is
 * on exactly when the model is installed.
 */
export function OrchestratorSection(props: SectionProps & { readonly api: OrchestratorApi }) {
  const { draft, onChange, api } = props
  const { info, refresh } = useOrchestratorInfo(api)
  const on = draft.orchestrator ?? info?.enabled ?? false
  return (
    <SettingsCard
      title="Orchestrator"
      blurb="A small model on this Mac reads each request and chooses the skill and the model for it. If it is off, missing or unsure, SIRUS uses its plain rules."
    >
      <div class="pill-grid">
        <ChoiceCard
          kind="checkbox"
          checked={on}
          onChange={(next) => {
            onChange({ ...draft, orchestrator: next })
          }}
          icon={<ChipIcon size={16} />}
          title="Orchestrator mode"
          sub={switchSub(draft.orchestrator, on)}
        />
      </div>
      {info?.choices !== undefined && info.choices.length > 1 && (
        <ModelChoices info={info} draft={draft} onChange={onChange} />
      )}
      {info !== null && <ModelTile api={api} info={info} refresh={refresh} />}
    </SettingsCard>
  )
}
