import type { ModelSummary } from '@sirus/app-api'
import { formatBytes, formatContext } from '../state/selectors.js'
import { CheckIcon, ChevronIcon } from '../ui/icons.js'
import { useAnchoredMenu } from './composer-menu.js'
import { groupModels } from './model-menu.js'

interface Props {
  readonly models: readonly ModelSummary[]
  readonly value: string | undefined
  readonly onChange: (name: string) => void
}

function detail(model: ModelSummary): string {
  return model.contextLength === undefined
    ? formatBytes(model.sizeBytes)
    : `${formatContext(model.contextLength)} · ${formatBytes(model.sizeBytes)}`
}

function Row({
  model,
  active,
  onPick,
}: {
  readonly model: ModelSummary
  readonly active: boolean
  readonly onPick: () => void
}) {
  return (
    <li role="none">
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
          <span class="opt-meta">{detail(model)}</span>
        </span>
        <span
          class={model.loaded ? 'led led-on' : 'led'}
          role="img"
          aria-label={model.loaded ? 'loaded' : 'not loaded'}
        />
        <span class="opt-check">{active && <CheckIcon size={14} />}</span>
      </button>
    </li>
  )
}

/** A popover list of models, grouped by tier when the data has one. */
export function ModelPicker({ models, value, onChange }: Props) {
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
                    onPick={() => {
                      onChange(model.name)
                      menu.close(true)
                    }}
                  />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
