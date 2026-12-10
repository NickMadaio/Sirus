import type { ModelSummary } from '@sirus/app-api'
import { formatBytes, formatContext } from '../state/selectors.js'
import { CheckIcon, ChevronIcon } from '../ui/icons.js'
import { useAnchoredMenu } from './composer-menu.js'
import { fitHint } from './memory-view.js'
import { groupModels } from './model-menu.js'

interface Props {
  readonly models: readonly ModelSummary[]
  readonly value: string | undefined
  readonly onChange: (name: string) => void
  /** Load a model that fits. Absent: no Load button. */
  readonly onLoad?: ((name: string) => void) | undefined
  /** Unload a model SIRUS loaded. Absent: no Unload buttons. */
  readonly onUnload?: ((name: string) => void) | undefined
  /** The model unloading now. */
  readonly unloading?: string | null | undefined
  /** The model loading now (from a pick or a Load button), shown on the chip. */
  readonly loading?: string | null | undefined
  /** Why the last load did not happen. */
  readonly problem?: string | null | undefined
}

function detail(model: ModelSummary): string {
  if (!model.loaded) return fitHint(model)?.text ?? formatBytes(model.sizeBytes)
  const size =
    model.contextLength === undefined
      ? formatBytes(model.sizeBytes)
      : `${formatContext(model.contextLength)} · ${formatBytes(model.sizeBytes)}`
  // SIRUS never unloads a model it did not load: say whose it is instead of offering a button.
  return model.ownedBySirus ? size : `${size} · loaded by another app`
}

function Row({
  model,
  active,
  loading,
  unloading,
  onPick,
  onLoad,
  onUnload,
}: {
  readonly model: ModelSummary
  readonly active: boolean
  readonly loading: boolean
  readonly unloading: boolean
  readonly onPick: () => void
  /** Present for a model that is not loaded and can be loaded from here. */
  readonly onLoad: (() => void) | undefined
  /** Present for a loaded model SIRUS owns, when it can be unloaded from here. */
  readonly onUnload: (() => void) | undefined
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
          title={wont ? detail(model) : undefined}
          aria-label={wont ? `${model.name} won't fit in memory right now` : `Load ${model.name}`}
          onClick={onLoad}
        >
          {loading ? 'Loading…' : wont ? "Won't fit" : 'Load'}
        </button>
      )}
      {onUnload !== undefined && model.loaded && model.ownedBySirus && (
        <button
          type="button"
          class="pill pill-quiet opt-load"
          disabled={unloading}
          aria-label={`Unload ${model.name} in the list`}
          onClick={onUnload}
        >
          {unloading ? 'Unloading…' : 'Unload'}
        </button>
      )}
    </li>
  )
}

/** A popover list of models, grouped by tier when the data has one. */
export function ModelPicker({
  models,
  value,
  onChange,
  onLoad,
  onUnload,
  unloading = null,
  loading = null,
  problem = null,
}: Props) {
  const menu = useAnchoredMenu({
    items: '[role="option"]',
    selected: (el) => el.getAttribute('aria-selected') === 'true',
    clear: '.composer-wrap',
  })
  const { open, placement } = menu
  const loadingName = loading !== null && loading === value ? loading : null
  const current = models.find((model) => model.name === value)
  const canUnloadCurrent =
    onUnload !== undefined && current?.loaded === true && current.ownedBySirus

  return (
    <div class="picker" ref={menu.root}>
      <button
        ref={menu.trigger}
        type="button"
        class="picker-btn"
        aria-label={
          loadingName !== null ? `Loading ${loadingName}…` : `Model: ${value ?? 'Default'}`
        }
        aria-busy={loadingName !== null}
        aria-haspopup="listbox"
        aria-expanded={open}
        onMouseDown={menu.holdFocus}
        onClick={menu.toggle}
      >
        {loadingName !== null && <span class="spinner" aria-hidden="true" />}
        <span>{loadingName !== null ? `Loading ${loadingName}…` : (value ?? 'Default')}</span>
        <ChevronIcon size={12} class="chev chev-down" />
      </button>
      {canUnloadCurrent && (
        <button
          type="button"
          class="pill pill-quiet picker-unload"
          disabled={unloading === current.name}
          aria-label={`Unload ${current.name}`}
          onClick={() => {
            onUnload(current.name)
          }}
        >
          {unloading === current.name ? 'Unloading…' : 'Unload'}
        </button>
      )}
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
                    unloading={unloading === model.name}
                    onUnload={
                      onUnload === undefined
                        ? undefined
                        : () => {
                            onUnload(model.name)
                          }
                    }
                    onLoad={
                      onLoad === undefined
                        ? undefined
                        : () => {
                            onLoad(model.name)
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
