import type { ModelSummary, Settings } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { CrossIcon } from '../ui/icons.js'

interface Props {
  readonly settings: Settings
  readonly models: readonly ModelSummary[]
  readonly onSave: (next: Settings) => void
  readonly onClose: () => void
}

/** Pure: the settings a form edit produces (roots are one per line). */
export function withRoots(settings: Settings, text: string): Settings {
  return {
    ...settings,
    workspaceRoots: text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== ''),
  }
}

/** Set an optional text field, or drop the key entirely when the text is blank. */
function optionalText<T extends object>(base: T, key: string, value: string): T {
  const rest = Object.fromEntries(Object.entries(base).filter(([name]) => name !== key))
  const text = value.trim()
  return (text === '' ? rest : { ...rest, [key]: text }) as T
}

function Field({
  label,
  hint,
  children,
}: {
  readonly label: string
  readonly hint?: string
  readonly children: preact.ComponentChildren
}) {
  return (
    <label class="field">
      <span class="field-label">{label}</span>
      {children}
      {hint !== undefined && <small>{hint}</small>}
    </label>
  )
}

/** The glass sheet for settings. Escape or the backdrop closes it. */
export function SettingsSheet({ settings, models, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(settings)
  const [roots, setRoots] = useState(settings.workspaceRoots.join('\n'))
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])

  return (
    <div
      class="scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        class="sheet card"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
        }}
      >
        <form
          class="sheet-form"
          onSubmit={(event) => {
            event.preventDefault()
            onSave(withRoots(draft, roots))
            onClose()
          }}
        >
          <header class="sheet-head">
            <h2>Settings</h2>
            <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}>
              <CrossIcon size={14} />
            </button>
          </header>
          <div class="sheet-body">
            <Field label="Runtime URL" hint="Where your local model runtime listens.">
              <input
                ref={first}
                type="url"
                value={draft.runtime.baseUrl}
                onInput={(e) => {
                  setDraft({
                    ...draft,
                    runtime: { ...draft.runtime, baseUrl: e.currentTarget.value },
                  })
                }}
              />
            </Field>
            <Field label="Default model">
              <select
                value={draft.defaultModel ?? ''}
                onChange={(e) => {
                  setDraft(optionalText(draft, 'defaultModel', e.currentTarget.value))
                }}
              >
                <option value="">Choose automatically</option>
                {models.map((model) => (
                  <option key={model.name} value={model.name}>
                    {model.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="SearXNG URL"
              hint="Optional. Without it SIRUS falls back to the built-in search."
            >
              <input
                type="url"
                value={draft.search.searxngUrl ?? ''}
                onInput={(e) => {
                  setDraft({
                    ...draft,
                    search: optionalText(draft.search, 'searxngUrl', e.currentTarget.value),
                  })
                }}
              />
            </Field>
            <label class="check">
              <input
                type="checkbox"
                checked={draft.search.ddgs}
                onChange={(e) => {
                  setDraft({ ...draft, search: { ...draft.search, ddgs: e.currentTarget.checked } })
                }}
              />
              <span>Use DuckDuckGo as a fallback</span>
            </label>
            <Field
              label="Shortcut"
              hint="The default is Control+Option+Space. Option+Space clashes with ChatGPT, so it is not used."
            >
              <input
                type="text"
                value={draft.shortcut}
                onInput={(e) => {
                  setDraft({ ...draft, shortcut: e.currentTarget.value })
                }}
              />
            </Field>
            <Field
              label="Workspace roots"
              hint="One folder per line. SIRUS only works inside these."
            >
              <textarea
                rows={3}
                value={roots}
                onInput={(e) => {
                  setRoots(e.currentTarget.value)
                }}
              />
            </Field>
            <Field label="Brain folder" hint="Coming in the memory milestone.">
              <input type="text" readOnly value={draft.brainPath ?? 'Not set yet'} />
            </Field>
          </div>
          <footer class="sheet-foot">
            <button type="button" class="pill pill-quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" class="pill pill-accent">
              Save
            </button>
          </footer>
        </form>
      </div>
    </div>
  )
}
