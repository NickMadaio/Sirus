import type { ModelSummary } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { formatBytes, formatContext } from '../state/selectors.js'
import { CheckIcon, ChevronIcon } from '../ui/icons.js'
import { useAnchoredMenu } from './composer-menu.js'
import { fitHint } from './memory-view.js'
import { groupModels } from './model-menu.js'

interface Props {
  readonly models: readonly ModelSummary[]
  readonly value: string | undefined
  readonly onChange: (name: string) => void
  /** Load a model that fits. Resolves null when loaded, else why not. Absent: no Load button. */
  readonly onLoad?: ((name: string) => Promise<string | null>) | undefined
}

function detail(model: ModelSummary): string {
  if (!model.loaded) return fitHint(model)?.text ?? formatBytes(model.sizeBytes)
  return model.contextLength === undefined
    ? formatBytes(model.sizeBytes)
    : `${formatContext(model.contextLength)} · ${formatBytes(model.sizeBytes)}`
}

function Row({
  model,
  active,
  loading,
  onPick,
  onLoad,
}: {
  readonly model: ModelSummary
  readonly active: boolean
  readonly loading: boolean
  readonly onPick: () => void
  /** Present for a model that is not loaded and can be loaded from here. */
  readonly onLoad: (() => void) | undefined
}) {
  const wont = fitHint(model)?.fits === false
  return (
    <li role="none" class="opt-row">
      <button
        type="button"
        role="option"
        tabIndex={-1}
        aria-selected={active}
        class={active ? 'opt opt-on' : 'opt'}
        onClick={onPick}
      >
        <span class="opt-text">
          <span class="opt-name">{model.name}</span>
          <span class={wont ? 'opt-meta opt-meta-wont' : 'opt-meta'}>{detail(model)}</span>
        </span>
        <span
          class={model.loaded ? 'led led-on' : 'led'}
          role="img"
          aria-label={model.loaded ? 'loaded' : 'not loaded'}
        />
        <span class="opt-check">{active && <CheckIcon size={14} />}</span>
      </button>
      {onLoad !== undefined && !model.loaded && (
        <button
          type="button"
          class="pill pill-quiet opt-load"
          disabled={loading || wont}
          aria-label={wont ? `${model.name} won't fit in memory right now` : `Load ${model.name}`}
          onClick={onLoad}
        >
          {loading ? 'Loading…' : wont ? "Won't fit" : 'Load'}
        </button>
      )}
    </li>
  )
}

/** A popover list of models, grouped by tier when the data has one. */
export function ModelPicker({ models, value, onChange, onLoad }: Props) {
  const [loading, setLoading] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = async (name: string): Promise<void> => {
    if (onLoad === undefined) return
    setLoading(name)
    setProblem(await onLoad(name))
    setLoading(null)
  }
  const menu = useAnchoredMenu({
    items: '[role="option"]',
    selected: (el) => el.getAttribute('aria-selected') === 'true',
    clear: '.composer-wrap',
  })
  const { open, placement } = menu

  return (
    <div class="picker" ref={menu.root}>
      <button
        ref={menu.trigger}
        type="button"
        class="picker-btn"
        aria-label={`Model: ${value ?? 'Default'}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onMouseDown={menu.holdFocus}
        onClick={menu.toggle}
      >
        <span>{value ?? 'Default'}</span>
        <ChevronIcon size={12} class="chev chev-down" />
      </button>
      {open && (
        <ul
          ref={menu.list}
          class={placement?.up === false ? 'menu menu-down' : 'menu'}
          style={menu.style}
          role="listbox"
          aria-label="Models"
          onMouseDown={menu.holdFocus}
          onKeyDown={menu.onKeyDown}
        >
          {models.length === 0 && <li class="menu-empty">No models found yet</li>}
          {groupModels(models).map((group) => (
            <li role="none" key={group.label ?? 'all'}>
              <ul role="group" class="menu-group" aria-label={group.label}>
                {group.label !== undefined && (
                  <li role="presentation" class="menu-heading">
                    {group.label}
                  </li>
                )}
                {group.models.map((model) => (
                  <Row
                    key={model.name}
                    model={model}
                    active={model.name === value}
                    loading={loading === model.name}
                    onLoad={
                      onLoad === undefined
                        ? undefined
                        : () => {
                            void load(model.name)
                          }
                    }
                    onPick={() => {
                      onChange(model.name)
                      menu.close(true)
                    }}
                  />
                ))}
              </ul>
            </li>
          ))}
          {problem !== null && (
            <li class="menu-empty" role="alert">
              {problem}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
