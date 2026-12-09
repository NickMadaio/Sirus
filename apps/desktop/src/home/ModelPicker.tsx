import type { ModelSummary } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { formatBytes, formatContext } from '../state/selectors.js'
import { ChevronIcon } from '../ui/icons.js'

interface Props {
  readonly models: readonly ModelSummary[]
  readonly value: string | undefined
  readonly onChange: (name: string) => void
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
    <li>
      <button
        type="button"
        role="option"
        aria-selected={active}
        class={active ? 'opt opt-on' : 'opt'}
        onClick={onPick}
      >
        <span
          class={model.loaded ? 'led led-on' : 'led'}
          role="img"
          aria-label={model.loaded ? 'loaded' : 'not loaded'}
        />
        <span class="opt-name">{model.name}</span>
        {model.profile !== undefined && (
          <span class={`tier tier-${model.profile.tier}`}>{model.profile.tier}</span>
        )}
        <span class="opt-meta">
          {model.contextLength === undefined
            ? formatBytes(model.sizeBytes)
            : `${formatContext(model.contextLength)} · ${formatBytes(model.sizeBytes)}`}
        </span>
      </button>
    </li>
  )
}

/** Shows each model's tier, context window and whether it is loaded. */
export function ModelPicker({ models, value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return undefined
    const close = (event: Event): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true)
        setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
    }
  }, [open])

  return (
    <div
      class="picker"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false)
      }}
    >
      <button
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
        <ul class="menu" role="listbox" aria-label="Models">
          {models.length === 0 && <li class="menu-empty">No models found yet</li>}
          {models.map((model) => (
            <Row
              key={model.name}
              model={model}
              active={model.name === value}
              onPick={() => {
                onChange(model.name)
                setOpen(false)
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
