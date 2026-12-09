import type { AppClient, SetupBrainBody, SetupBrainDone, SetupBrainFind } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { bridge } from '../ui/bridge.js'
import { Async } from './Async.js'
import { BRAIN_MODES, SCAN_TEXT } from './copy.js'
import { messageOf, useAsync } from './use-async.js'

type Mode = SetupBrainBody['action']

function Ready({ done }: { readonly done: SetupBrainDone }) {
  return (
    <div class="setup-ok" role="status">
      <p>
        Brain ready at <code>{done.brain.path}</code>
      </p>
      {done.notes.map((note) => (
        <p key={note} class="setup-note">
          {note}
        </p>
      ))}
    </div>
  )
}

function Picker({
  find,
  apply,
  busy,
}: {
  readonly find: SetupBrainFind
  readonly apply: (body: SetupBrainBody) => void
  readonly busy: boolean
}) {
  const [mode, setMode] = useState<Mode>('create')
  const [path, setPath] = useState(find.defaultPath)
  const [allowEmpty, setAllowEmpty] = useState(false)
  const picker = bridge().pickFolder
  const choose = (next: Mode): void => {
    setMode(next)
    if (next === 'create' && path === '') setPath(find.defaultPath)
  }
  return (
    <form
      class="setup-form"
      onSubmit={(event) => {
        event.preventDefault()
        apply({
          action: mode,
          path,
          ...(mode === 'adopt' && allowEmpty ? { confirmEmpty: true } : {}),
        })
      }}
    >
      <div class="setup-choices" role="radiogroup" aria-label="What to do">
        {BRAIN_MODES.map((option) => (
          <label key={option.id} class="check">
            <input
              type="radio"
              name="brain-mode"
              checked={mode === option.id}
              onChange={() => {
                choose(option.id)
              }}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      <label class="field">
        <span class="field-label">{BRAIN_MODES.find((m) => m.id === mode)?.field}</span>
        <input
          type="text"
          value={path}
          onInput={(e) => {
            setPath(e.currentTarget.value)
          }}
          spellcheck={false}
        />
      </label>
      {mode === 'adopt' && (
        <label class="check">
          <input
            type="checkbox"
            checked={allowEmpty}
            onChange={(e) => {
              setAllowEmpty(e.currentTarget.checked)
            }}
          />
          <span>Use it even if it has no notes (.md files) yet</span>
        </label>
      )}
      {find.syncNote !== undefined && mode === 'create' && (
        <p class="setup-note">{find.syncNote}</p>
      )}
      <div class="setup-actions">
        {picker !== undefined && (
          <button
            type="button"
            class="pill pill-quiet"
            onClick={() => {
              void picker().then((picked) => {
                if (picked !== null) setPath(picked)
              })
            }}
          >
            Browse…
          </button>
        )}
        <button type="submit" class="pill pill-accent" disabled={busy || path.trim() === ''}>
          {mode === 'create'
            ? 'Create brain'
            : mode === 'adopt'
              ? 'Use this folder'
              : 'Use this brain'}
        </button>
      </div>
    </form>
  )
}

function Found({
  find,
  apply,
}: {
  readonly find: SetupBrainFind
  readonly apply: (body: SetupBrainBody) => void
}) {
  const brain = find.brain
  if (brain === undefined) return null
  return (
    <div class="setup-ask">
      <p>
        SIRUS found a brain at <code>{brain.path}</code>.
      </p>
      {brain.readOnly && (
        <p class="setup-note">It is read-only here, so SIRUS can read it but not add to it.</p>
      )}
      <button
        type="button"
        class="pill pill-accent"
        onClick={() => {
          apply({ action: 'locate', path: brain.path })
        }}
      >
        Use this brain
      </button>
    </div>
  )
}

function Choose({
  find,
  apply,
}: {
  readonly find: SetupBrainFind
  readonly apply: (body: SetupBrainBody) => void
}) {
  return (
    <div class="setup-ask">
      <p>SIRUS found more than one brain. Pick the one to use; the others are left alone.</p>
      <ul class="setup-list">
        {find.candidates.map((candidate) => (
          <li key={candidate.path} class="setup-row">
            <span class="setup-row-main">
              <code>{candidate.path}</code>
              <small>
                {String(candidate.noteCount)} notes · changed{' '}
                {new Date(candidate.lastModifiedMs).toLocaleDateString()}
              </small>
            </span>
            <button
              type="button"
              class="pill pill-quiet"
              onClick={() => {
                apply({ action: 'locate', path: candidate.path })
              }}
            >
              Use this one
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Body({
  client,
  find,
  reload,
}: {
  readonly client: AppClient
  readonly find: SetupBrainFind
  readonly reload: (scan: boolean) => void
}) {
  const [done, setDone] = useState<SetupBrainDone | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const apply = (body: SetupBrainBody): void => {
    setBusy(true)
    setProblem(null)
    client.setup.applyBrain(body).then(
      (result) => {
        setDone(result)
        setBusy(false)
      },
      (error: unknown) => {
        setProblem(messageOf(error))
        setBusy(false)
      },
    )
  }
  if (done !== null) return <Ready done={done} />
  return (
    <>
      <p class="setup-note">{find.reason}</p>
      {find.status === 'found' && <Found find={find} apply={apply} />}
      {find.status === 'choose' && <Choose find={find} apply={apply} />}
      {find.status === 'unavailable' && (
        <div class="setup-ask">
          <p>
            The saved brain at <code>{find.unavailablePath}</code> is unavailable (a drive may be
            unplugged). SIRUS will not create a new brain over it.
          </p>
          <button
            type="button"
            class="pill pill-quiet"
            onClick={() => {
              reload(find.scanned)
            }}
          >
            Retry
          </button>
        </div>
      )}
      {(find.status === 'none' || find.status === 'unavailable') && (
        <Picker find={find} apply={apply} busy={busy} />
      )}
      {find.status === 'none' && !find.scanned && (
        <div class="setup-ask">
          <p class="setup-note">{SCAN_TEXT}</p>
          <button
            type="button"
            class="pill pill-quiet"
            onClick={() => {
              reload(true)
            }}
          >
            Look in Documents
          </button>
        </div>
      )}
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
    </>
  )
}

/** Step 2: find, create, adopt or locate the brain. */
export function BrainStep({ client }: { readonly client: AppClient }) {
  const [scan, setScan] = useState(false)
  const { state, reload } = useAsync(() => client.setup.brain(scan))
  return (
    <Async state={state} onRetry={reload}>
      {(find) => (
        <Body
          client={client}
          find={find}
          reload={(next) => {
            setScan(next)
            reload()
          }}
        />
      )}
    </Async>
  )
}
