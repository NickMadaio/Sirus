import { useEffect, useRef, useState } from 'preact/hooks'
import type { ProjectResult } from '../state/projects.js'
import { FolderIcon } from '../ui/icons.js'

/** The project's name as an input in place: Enter saves, Escape (or leaving it) cancels. */
export function ProjectRename(props: {
  readonly name: string
  readonly onSave: (name: string) => Promise<ProjectResult>
  readonly onDone: () => void
}) {
  const [value, setValue] = useState(props.name)
  const [error, setError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  const save = (): void => {
    const next = value.trim()
    if (next === props.name) {
      props.onDone()
      return
    }
    setBusy(true)
    setError(undefined)
    void props.onSave(next).then((result) => {
      setBusy(false)
      if (result.ok) props.onDone()
      else setError(result.message)
    })
  }

  return (
    <form
      class="group-rename"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) save()
      }}
    >
      <FolderIcon size={13} />
      <input
        ref={input}
        class="rename-input"
        value={value}
        aria-label="Project name"
        aria-invalid={error !== undefined}
        maxLength={200}
        onInput={(event) => {
          setValue(event.currentTarget.value)
          setError(undefined)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          props.onDone()
        }}
        onBlur={() => {
          if (!busy) props.onDone()
        }}
      />
      {error !== undefined && (
        <p class="project-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
