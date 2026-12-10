import { useEffect } from 'preact/hooks'
import type { ModelSummary } from '@sirus/app-api'
import { formatBytes, formatContext } from '../state/selectors.js'
import { CheckIcon, ChevronIcon } from '../ui/icons.js'
import { useAnchoredMenu } from './composer-menu.js'
import { fitHint } from './memory-view.js'
import { groupModels } from './model-menu.js'
import { useUnloadFlow } from './use-unload-flow.js'

interface Props {
  readonly models: readonly ModelSummary[]
  readonly value: string | undefined
  readonly onChange: (name: string) => void
  /** Load a model that fits. Absent: no Load button. */
  readonly onLoad?: ((name: string) => void) | undefined
  /**
   * Unload a loaded model. `confirmed` is true once the user agreed to unload another app's
   * model. Absent: no Unload buttons.
   */
  readonly onUnload?: ((name: string, confirmed: boolean) => void) | undefined
  /** A model the core wants confirmed (another app loaded it after the list was drawn). */
  readonly confirmFor?: string | null | undefined
  /** The question for `confirmFor` was shown. */
  readonly onConfirmShown?: (() => void) | undefined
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
  onMenu,
}: {
  readonly model: ModelSummary
  readonly active: boolean
  readonly loading: boolean
  readonly unloading: boolean
  readonly onPick: () => void
  /** Present for a model that is not loaded and can be loaded from here. */
  readonly onLoad: (() => void) | undefined
  /** Present for a loaded model, when it can be unloaded from here. */
  readonly onUnload: ((button: HTMLElement) => void) | undefined
  /** Right-click on a loaded model's row. */
  readonly onMenu: ((event: MouseEvent) => void) | undefined
}) {
  const wont = fitHint(model)?.fits === false
  return (
    <li
      role="none"
      class="opt-row"
      onContextMenu={model.loaded && onMenu !== undefined ? onMenu : undefined}
    >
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
      {onUnload !== undefined && model.loaded && (
        <button
          type="button"
          class="pill pill-quiet opt-load"
          disabled={unloading}
          aria-label={`Unload ${model.name} in the list`}
          onClick={(event) => {
            onUnload(event.currentTarget)
          }}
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
  confirmFor = null,
  onConfirmShown,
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
  const canUnloadCurrent = onUnload !== undefined && current?.loaded === true
  const flow = useUnloadFlow(
    (names, confirmed) => {
      names.forEach((name) => onUnload?.(name, confirmed))
    },
    { busy: unloading !== null },
  )
  useEffect(() => {
    if (confirmFor === null) return
    flow.reask(confirmFor)
    onConfirmShown?.()
  }, [confirmFor])
  const ask = (model: ModelSummary, button: HTMLElement): void => {
    flow.request({
      names: [model.name],
      allOwned: model.ownedBySirus,
      at: flow.pointOf(button),
    })
  }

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
          onClick={(event) => {
            ask(current, event.currentTarget)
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
          {groupModels(models, value).map((group) => (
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
                        : (button) => {
                            ask(model, button)
                          }
                    }
                    onMenu={
                      onUnload === undefined
                        ? undefined
                        : (event) => {
                            flow.openMenu(event, model.name, model.ownedBySirus)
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
      {flow.view}
    </div>
  )
}
