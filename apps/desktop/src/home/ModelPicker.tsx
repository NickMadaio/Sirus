import type { ModelSummary } from '@sirus/app-api'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { formatBytes, formatContext } from '../state/selectors.js'
import { CheckIcon, ChevronIcon } from '../ui/icons.js'
import { groupModels, placeMenu, type MenuPlacement } from './model-menu.js'

interface Props {
  readonly models: readonly ModelSummary[]
  readonly value: string | undefined
  readonly onChange: (name: string) => void
}

/** Matches the 8px gap in `.menu` (styles/composer.css). */
const MENU_GAP = 8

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

function measure(anchor: HTMLElement): MenuPlacement {
  const box = anchor.getBoundingClientRect()
  const clearTop = anchor.closest('.composer-wrap')?.getBoundingClientRect().top
  return placeMenu(
    {
      left: box.left,
      top: box.top,
      bottom: box.bottom,
      ...(clearTop === undefined ? {} : { clearTop }),
    },
    { width: window.innerWidth, height: window.innerHeight },
  )
}

function nextIndex(key: string, current: number, count: number): number | undefined {
  if (key === 'ArrowDown') return Math.min(current + 1, count - 1)
  if (key === 'ArrowUp') return Math.max(current - 1, 0)
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return undefined
}

/** A popover list of models, grouped by tier when the data has one. */
export function ModelPicker({ models, value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [placement, setPlacement] = useState<MenuPlacement | undefined>(undefined)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)

  const options = (): HTMLElement[] =>
    Array.from(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])

  const close = (restoreFocus: boolean): void => {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open || root.current === null) return
    setPlacement(measure(root.current))
    const all = options()
    const selected = all.findIndex((el) => el.getAttribute('aria-selected') === 'true')
    all[Math.max(selected, 0)]?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const outside = (event: Event): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true)
        setOpen(false)
    }
    const resize = (): void => {
      if (root.current !== null) setPlacement(measure(root.current))
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', resize)
    }
  }, [open])

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close(true)
      return
    }
    if (event.key === 'Enter' && document.activeElement instanceof HTMLElement) {
      if (options().includes(document.activeElement)) {
        event.preventDefault()
        document.activeElement.click()
      }
      return
    }
    const all = options()
    const target = nextIndex(
      event.key,
      all.indexOf(document.activeElement as HTMLElement),
      all.length,
    )
    if (target === undefined) return
    event.preventDefault()
    all[target]?.focus()
  }

  const style =
    placement === undefined
      ? undefined
      : `max-height:${String(placement.maxHeight)}px;width:${String(placement.width)}px;margin-left:${String(placement.shiftX)}px${placement.up ? `;bottom:calc(100% + ${String(placement.lift + MENU_GAP)}px)` : ''}`

  return (
    <div class="picker" ref={root}>
      <button
        ref={trigger}
        type="button"
        class="picker-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v)
        }}
      >
        <span class="caption">Model</span>
        <span>{value ?? 'Default'}</span>
        <ChevronIcon size={12} class="chev chev-down" />
      </button>
      {open && (
        <ul
          ref={list}
          class={placement?.up === false ? 'menu menu-down' : 'menu'}
          style={style}
          role="listbox"
          aria-label="Models"
          onKeyDown={onKeyDown}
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
                      close(true)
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
