import { AppApiError, type CreateSkillBody, type SkillInfo } from '@sirus/app-api'
import { useEffect, useRef, useState } from 'preact/hooks'
import { SKILL_NAME_MAX, skillNameProblem } from './skill-rules.js'
import { KEY_CAPTURE_ATTR } from './settings-shell.js'

const DESCRIPTION_MAX = 1024

/** What to tell someone whose new skill could not be made. */
export function createErrorMessage(error: unknown): string {
  if (error instanceof AppApiError && error.status === 409) {
    return 'A skill with that name already exists. Pick another name.'
  }
  if (error instanceof AppApiError && error.status === 400) return error.message
  return 'Could not make the skill. Try again.'
}

interface Props {
  readonly onCreate: (body: CreateSkillBody) => Promise<SkillInfo>
  readonly onCreated: (skill: SkillInfo) => void
  readonly onCancel: () => void
}

/** A small card with a name and a description. It makes a SKILL.md from a template. */
export function NewSkillCard({ onCreate, onCreated, onCancel }: Props) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // A blank name is not an error yet; only what was typed is judged.
  const nameProblem = name === '' ? null : skillNameProblem(name)
  const ready = skillNameProblem(name) === null && description.trim() !== '' && !busy
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => {
    first.current?.focus()
  }, [])
  const attrs = { [KEY_CAPTURE_ATTR]: '' }

  const submit = (event: Event): void => {
    event.preventDefault()
    if (!ready) return
    setBusy(true)
    setFailure(null)
    onCreate({ name, description: description.trim() }).then(onCreated, (error: unknown) => {
      setBusy(false)
      setFailure(createErrorMessage(error))
    })
  }

  return (
    <form
      class="sk-new"
      aria-label="New skill"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onCancel()
        }
      }}
      {...attrs}
    >
      <label class="s-field">
        <span class="s-field-label">Name</span>
        <input
          ref={first}
          type="text"
          value={name}
          maxLength={SKILL_NAME_MAX + 8}
          placeholder="commit-message"
          autoComplete="off"
          spellcheck={false}
          aria-invalid={nameProblem !== null}
          aria-describedby="sk-new-name-hint"
          onInput={(event) => {
            setName(event.currentTarget.value)
          }}
        />
        <small id="sk-new-name-hint" class={nameProblem === null ? undefined : 'sk-problem'}>
          {nameProblem ?? 'Lowercase letters, digits and hyphens, up to 64.'}
        </small>
      </label>
      <label class="s-field">
        <span class="s-field-label">Description</span>
        <input
          type="text"
          value={description}
          maxLength={DESCRIPTION_MAX}
          placeholder="Write a commit message from a diff. Use when asked for one."
          onInput={(event) => {
            setDescription(event.currentTarget.value)
          }}
        />
        <small>Say what it does and when to use it. SIRUS reads this to decide.</small>
      </label>
      {failure !== null && (
        <p class="sk-problem" role="alert">
          {failure}
        </p>
      )}
      <div class="sk-new-actions">
        <button type="button" class="pill pill-quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="pill pill-accent" disabled={!ready}>
          {busy ? 'Making…' : 'Make skill'}
        </button>
      </div>
    </form>
  )
}
