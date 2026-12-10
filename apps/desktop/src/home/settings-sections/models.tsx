import { MODEL_ROLES, type ModelRole, type Settings } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { LinkIcon } from '../../ui/icons.js'
import { ChipIcon } from '../../ui/icons-settings.js'
import { isLocalUrl, optionalText, ROLE_LABELS, withRole } from '../settings-edit.js'
import { Field } from '../settings-parts.js'
import { LoadedNow } from './loaded-now.js'
import { ModelHero, ModelTabs, type ModelTab } from './model-hero.js'
import { OrchestratorSection } from './orchestrator.js'
import { SuggestedSection } from './suggested.js'
import type { SectionProps } from './types.js'

const DEFAULT_TAB: ModelTab = {
  id: 'default',
  label: 'Default',
  blurb: 'Answers new chats unless a job calls for a different model.',
}

const TABS: readonly ModelTab[] = [
  DEFAULT_TAB,
  ...MODEL_ROLES.map((role) => ({
    id: role,
    label: ROLE_LABELS[role].split(' (')[0] ?? role,
    blurb: roleBlurb(role),
  })),
]

function roleBlurb(role: ModelRole): string {
  switch (role) {
    case 'small':
      return 'Quick answers and small jobs. The router picks a model for each job from these.'
    case 'standard':
      return 'Everyday work that is not quick and not hard.'
    case 'large':
      return 'Hard problems that need the most thinking.'
    case 'coder':
      return 'Writing and fixing code.'
    case 'vision':
      return 'Reading images.'
  }
}

/** The model chosen for a tab, or '' when SIRUS chooses. */
export function modelFor(settings: Settings, tab: string): string {
  return tab === 'default'
    ? (settings.defaultModel ?? '')
    : (settings.roles?.[tab as ModelRole] ?? '')
}

/** Pure: the settings after choosing a model for a tab. */
export function withModelFor(settings: Settings, tab: string, model: string): Settings {
  return tab === 'default'
    ? optionalText(settings, 'defaultModel', model)
    : withRole(settings, tab as ModelRole, model)
}

type Segment = 'models' | 'runtime'

export function ModelsSection(props: SectionProps) {
  const { draft, onChange, models, modelsApi } = props
  const [segment, setSegment] = useState<Segment>('models')
  const [tab, setTab] = useState('default')
  const current = modelFor(draft, 'default')
  const local = isLocalUrl(draft.runtime.baseUrl)
  return (
    <>
      <div class="s-status">
        <span class="s-tile">
          <ChipIcon size={18} />
        </span>
        <span class="s-status-text">
          <strong>{current === '' ? 'Chosen automatically' : current}</strong>
          <small>
            {current === '' ? 'SIRUS picks a model for each chat.' : 'Answers new chats.'}
          </small>
        </span>
        <span class="s-badge">{local ? 'On this Mac' : 'On your network'}</span>
      </div>
      <div class="s-segment" role="tablist" aria-label="Models page">
        {(['models', 'runtime'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={segment === id}
            class={segment === id ? 's-seg is-on' : 's-seg'}
            onClick={() => {
              setSegment(id)
            }}
          >
            {id === 'models' ? <ChipIcon size={14} /> : <LinkIcon size={14} />}
            {id === 'models' ? 'Models' : 'Runtime'}
          </button>
        ))}
      </div>
      {segment === 'models' ? (
        <>
          <ModelTabs
            tabs={TABS}
            current={tab}
            inUse={(id) => modelFor(draft, id) !== ''}
            onSelect={setTab}
          />
          <ModelHero
            tab={TABS.find((t) => t.id === tab) ?? DEFAULT_TAB}
            value={modelFor(draft, tab)}
            models={models}
            onPick={(model) => {
              onChange(withModelFor(draft, tab, model))
            }}
          />
          {props.orchestratorApi !== undefined && (
            <OrchestratorSection {...props} api={props.orchestratorApi} />
          )}
          {modelsApi !== undefined && <LoadedNow api={modelsApi} models={models} />}
          {props.suggestedApi !== undefined && (
            <SuggestedSection
              api={props.suggestedApi}
              onChanged={() => void modelsApi?.refresh()}
            />
          )}
          <details class="s-how">
            <summary>How your models work together</summary>
            <p>
              SIRUS looks at each job and hands it to the role that fits: small for quick answers,
              large for hard problems, coder for code, vision for images. A role you leave on
              automatic falls back to the default model.
            </p>
          </details>
        </>
      ) : (
        <section class="s-card">
          <h3>Ollama</h3>
          <p class="s-blurb">The local runtime SIRUS talks to.</p>
          <Field label="Runtime URL" hint="Where your local model runtime listens.">
            <input
              type="url"
              value={draft.runtime.baseUrl}
              onInput={(event) => {
                onChange({
                  ...draft,
                  runtime: { ...draft.runtime, baseUrl: event.currentTarget.value },
                })
              }}
            />
          </Field>
        </section>
      )}
    </>
  )
}
