import type { ModelSummary } from '@sirus/app-api'

export interface ModelTab {
  readonly id: string
  readonly label: string
  readonly blurb: string
}

interface TabsProps {
  readonly tabs: readonly ModelTab[]
  readonly current: string
  readonly inUse: (id: string) => boolean
  readonly onSelect: (id: string) => void
}

/** A rounded track of tabs, one per role; a green dot marks a role with a model chosen. */
export function ModelTabs({ tabs, current, inUse, onSelect }: TabsProps) {
  return (
    <div class="s-tabs" role="tablist" aria-label="Model roles">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === current}
          class={tab.id === current ? 's-tab is-on' : 's-tab'}
          onClick={() => {
            onSelect(tab.id)
          }}
        >
          {tab.label}
          {inUse(tab.id) && <span class="s-dot" aria-label="in use" />}
        </button>
      ))}
    </div>
  )
}

interface HeroProps {
  readonly tab: ModelTab
  readonly value: string
  readonly models: readonly ModelSummary[]
  readonly onPick: (model: string) => void
}

/** The big card for one role: its name, what it does, whether it is in use, and a picker. */
export function ModelHero({ tab, value, models, onPick }: HeroProps) {
  return (
    <section class="s-hero">
      <h3>{tab.label}</h3>
      <p class="s-blurb s-center">{tab.blurb}</p>
      <p class={value === '' ? 's-state' : 's-state is-in-use'}>
        <span class="s-dot" aria-hidden="true" />
        {value === '' ? 'Chosen automatically' : 'In use'}
      </p>
      <select
        class="s-select"
        aria-label={`Model for ${tab.label}`}
        value={value}
        onChange={(event) => {
          onPick(event.currentTarget.value)
        }}
      >
        <option value="">Choose automatically</option>
        {models.map((model) => (
          <option key={model.name} value={model.name}>
            {model.name}
          </option>
        ))}
      </select>
      {value !== '' && (
        <button
          type="button"
          class="s-link"
          onClick={() => {
            onPick('')
          }}
        >
          Let SIRUS choose
        </button>
      )}
    </section>
  )
}
