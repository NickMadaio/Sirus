import type { CreateProjectBody } from '@sirus/app-api'
import { useEffect, useId, useRef, useState } from 'preact/hooks'
import type { ProjectResult } from '../state/projects.js'
import { bridge } from '../ui/bridge.js'
import { abbreviateHome, DEFAULT_PARENT_LABEL, middleEllipsize } from './project-paths.js'

/** The body for "New folder…": the location is left out while it is the default. */
export function newFolderBody(name: string, parent: string | undefined): CreateProjectBody {
  return parent === undefined
    ? { mode: 'create', name: name.trim() }
    : { mode: 'create', name: name.trim(), parent }
}

interface Props {
  readonly style: string | undefined
  readonly onCreate: (body: CreateProjectBody) => Promise<ProjectResult>
  readonly onClose: () => void
}

/** A small card: a name, where the folder goes, and Create. */
export function NewFolderCard({ style, onCreate, onClose }: Props) {
  const [name, setName] = useState('')
  const [parent, setParent] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const root = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const nameId = useId()
  const pick = bridge().pickFolder

  useEffect(() => {
    input.current?.focus()
    const outside = (event: Event): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) onClose()
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
    }
  }, [])

  const change = async (): Promise<void> => {
    try {
      const folder = await pick?.()
      if (folder !== null && folder !== undefined) setParent(folder)
    } catch {
      setError('Could not open the folder chooser.')
    }
    input.current?.focus()
  }

  const submit = (): void => {
    if (busy || name.trim() === '') return
    setBusy(true)
    setError(undefined)
    void onCreate(newFolderBody(name, parent)).then((result) => {
      setBusy(false)
      if (result.ok) onClose()
      else setError(result.message)
    })
  }

  const where = parent === undefined ? DEFAULT_PARENT_LABEL : abbreviateHome(parent)
  return (
    <form
      ref={root}
      class="confirm project-card"
      aria-label="New folder"
      style={style}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <p class="confirm-title">New folder</p>
      <label class="card-label" for={nameId}>
        Name
      </label>
      <input
        id={nameId}
        ref={input}
        class="card-input"
        value={name}
        maxLength={200}
        autocomplete="off"
        spellcheck={false}
        aria-invalid={error !== undefined}
        onInput={(event) => {
          setName(event.currentTarget.value)
          setError(undefined)
        }}
      />
      <p class="card-where">
        <span class="card-where-label">In</span>
        <span class="card-where-path" title={parent ?? DEFAULT_PARENT_LABEL}>
          {middleEllipsize(where, 26)}
        </span>
        {pick !== undefined && (
          <button type="button" class="link-btn card-change" onClick={() => void change()}>
            Change…
          </button>
        )}
      </p>
      {error !== undefined && (
        <p class="confirm-error" role="alert">
          {error}
        </p>
      )}
      <div class="confirm-actions">
        <button type="button" class="pill pill-quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" class="pill pill-accent" disabled={busy || name.trim() === ''}>
          Create
        </button>
      </div>
    </form>
  )
}
