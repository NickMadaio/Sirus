import { MODEL_ROLES, type ModelRole, type ModelSummary, type Settings } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ensureNotifyPermission } from '../notify/notifier.js'
import { bridge } from '../ui/bridge.js'
import { CrossIcon } from '../ui/icons.js'

interface Props {
  readonly settings: Settings
  readonly models: readonly ModelSummary[]
  readonly onSave: (next: Settings) => void
  readonly onClose: () => void
  /** Open first-run setup again. */
  readonly onRunSetup?: () => void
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

type QuitChoice = NonNullable<Settings['unloadOnQuit']>

const ROLE_LABELS: Readonly<Record<ModelRole, string>> = {
  small: 'Small (quick answers)',
  standard: 'Standard',
  large: 'Large (hard problems)',
  coder: 'Coder',
  vision: 'Vision (images)',
}

/** Pure: pick the model for a router role, or clear it (blank) so SIRUS chooses. */
export function withRole(settings: Settings, role: ModelRole, model: string): Settings {
  const kept = Object.entries(settings.roles ?? {}).filter(([name]) => name !== role)
  const next: [string, string][] = model === '' ? kept : [...kept, [role, model]]
  const rest = Object.fromEntries(Object.entries(settings).filter(([name]) => name !== 'roles'))
  return (next.length === 0 ? rest : { ...rest, roles: Object.fromEntries(next) }) as Settings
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
  readonly hint?: string | undefined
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
export function SettingsSheet({ settings, models, onSave, onClose, onRunSetup }: Props) {
  const [draft, setDraft] = useState(settings)
  const [roots, setRoots] = useState(settings.workspaceRoots.join('\n'))
  const first = useRef<HTMLInputElement>(null)
  const notify = bridge().notify
  const inShell = bridge().core !== undefined
  const [claimOwner, setClaimOwner] = useState<string | null>(null)
  useEffect(() => first.current?.focus(), [])
  useEffect(() => {
    void bridge()
      .chatbarClaim?.()
      .then(setClaimOwner, () => undefined)
  }, [])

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
            <label class="check">
              <input
                type="checkbox"
                checked={draft.socialX === true}
                onChange={(e) => {
                  setDraft({ ...draft, socialX: e.currentTarget.checked })
                }}
              />
              <span>Include X (Twitter) in social search</span>
            </label>
            <label class="check">
              <input
                type="checkbox"
                checked={draft.computerUse === true}
                onChange={(e) => {
                  setDraft({ ...draft, computerUse: e.currentTarget.checked })
                }}
              />
              <span>Let SIRUS use apps on this Mac (asks per app)</span>
            </label>
            {notify !== undefined && (
              <label class="check">
                <input
                  type="checkbox"
                  checked={draft.notifications !== false}
                  onChange={(e) => {
                    const on = e.currentTarget.checked
                    setDraft({ ...draft, notifications: on })
                    // The one place the system may be asked, and only when the user turns this on.
                    if (on) void ensureNotifyPermission(notify).catch(() => false)
                  }}
                />
                <span>Notify me when a chat needs me or finishes (while SIRUS is in the back)</span>
              </label>
            )}
            {notify !== undefined && draft.notifications !== false && (
              <label class="check">
                <input
                  type="checkbox"
                  checked={draft.notificationTitles === true}
                  onChange={(e) => {
                    setDraft({ ...draft, notificationTitles: e.currentTarget.checked })
                  }}
                />
                <span>Include chat titles in notifications (they can show on a locked screen)</span>
              </label>
            )}
            {inShell && (
              <Field
                label="When I quit SIRUS"
                hint="Only a model SIRUS loaded itself is ever unloaded, never another app's."
              >
                <select
                  value={draft.unloadOnQuit ?? 'ask'}
                  onChange={(e) => {
                    setDraft({ ...draft, unloadOnQuit: e.currentTarget.value as QuitChoice })
                  }}
                >
                  <option value="ask">Ask me whether to unload it</option>
                  <option value="unload">Always unload it</option>
                  <option value="keep">Always keep it loaded</option>
                </select>
              </Field>
            )}
            {MODEL_ROLES.map((role) => (
              <Field
                key={role}
                label={`Model for ${ROLE_LABELS[role]}`}
                hint={
                  role === 'small' ? 'The router picks a model for each job from these.' : undefined
                }
              >
                <select
                  value={draft.roles?.[role] ?? ''}
                  onChange={(e) => {
                    setDraft(withRole(draft, role, e.currentTarget.value))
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
            ))}
            <Field
              label="Shortcut"
              hint={
                claimOwner === null
                  ? 'The default is Control+Option+Space. Option+Space clashes with ChatGPT, so it is not used.'
                  : `The chat bar is handled by ${claimOwner}. SIRUS's own shortcut is off meanwhile.`
              }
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
            <Field label="Brain folder" hint="Chosen in setup.">
              <input type="text" readOnly value={draft.brainPath ?? 'Not set yet'} />
            </Field>
            {onRunSetup !== undefined && (
              <div class="field">
                <span class="field-label">First-run setup</span>
                <button type="button" class="pill pill-quiet" onClick={onRunSetup}>
                  Run setup again
                </button>
                <small>Models, brain, search, accounts and permissions, one step at a time.</small>
              </div>
            )}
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
