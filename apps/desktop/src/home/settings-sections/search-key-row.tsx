import type { SearchKeyProvider } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import type { SearchKeys } from './use-search-keys.js'

const NAMES: Readonly<Record<SearchKeyProvider, string>> = {
  brave: 'Brave',
  tavily: 'Tavily',
  exa: 'Exa',
}

const NOTES: Readonly<Partial<Record<SearchKeyProvider, string>>> = {
  tavily: 'Tavily has a free plan.',
}

interface Props {
  readonly provider: SearchKeyProvider
  readonly keys: SearchKeys
}

/** One provider's key: "Set key…" opens a password field; a saved key is never shown again. */
export function SearchKeyRow({ provider, keys }: Props) {
  const name = NAMES[provider]
  const saved = keys.flags[provider] === true
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const close = (): void => {
    setEditing(false)
    setValue('')
  }
  const act = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      await work()
      close()
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : 'That did not work.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <li class="key-row">
      <div class="key-line">
        <span class="key-name">{name}</span>
        {NOTES[provider] !== undefined && <small class="key-note">{NOTES[provider]}</small>}
        {saved && !editing ? (
          <span class="key-saved">
            <span class="key-ok">Key saved</span>
            <button
              type="button"
              class="pill pill-quiet"
              disabled={busy}
              aria-label={`Remove the ${name} key`}
              onClick={() => {
                void act(() => keys.remove(provider))
              }}
            >
              Remove
            </button>
          </span>
        ) : (
          !editing && (
            <button
              type="button"
              class="pill pill-quiet"
              aria-label={`Set the ${name} key`}
              onClick={() => {
                setEditing(true)
              }}
            >
              Set key…
            </button>
          )
        )}
      </div>
      {editing && (
        <form
          class="key-form"
          onSubmit={(event) => {
            event.preventDefault()
            void act(() => keys.save(provider, value.trim()))
          }}
        >
          <input
            type="password"
            autocomplete="off"
            spellcheck={false}
            aria-label={`${name} API key`}
            placeholder="Paste the key"
            value={value}
            onInput={(event) => {
              setValue(event.currentTarget.value)
            }}
          />
          <button type="submit" class="pill pill-accent" disabled={busy || value.trim() === ''}>
            Save key
          </button>
          <button type="button" class="pill pill-quiet" onClick={close}>
            Cancel
          </button>
        </form>
      )}
      {failure !== null && (
        <p class="dl-error" role="alert">
          {failure}
        </p>
      )}
    </li>
  )
}
