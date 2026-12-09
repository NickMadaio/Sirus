import type { BrainInfo, SetupBrainBody, SetupBrainFind, SetupClient } from '@sirus/app-api'
import { useEffect, useState } from 'preact/hooks'
import { bridge } from '../ui/bridge.js'
import { Async } from '../setup/Async.js'
import { messageOf, useAsync } from '../setup/use-async.js'
import { BrainCandidates } from './BrainCandidates.js'

export const ACCESS_NOTE = 'macOS may ask SIRUS for access to your Documents folder.'

/** The brain already in use, as the Brain view knows it. */
export interface CurrentBrain {
  readonly path: string
  readonly name?: string | undefined
}

function statusText(
  find: SetupBrainFind,
  used: BrainInfo | null,
  fallback: CurrentBrain | undefined,
): string {
  const current = used ?? find.brain ?? fallback
  if (current !== undefined) return `Using ${current.name ?? current.path}`
  if (find.status === 'choose') {
    const count = find.candidates.length
    return `Found ${String(count)} possible ${count === 1 ? 'brain' : 'brains'}`
  }
  if (find.status === 'unavailable') return 'The saved brain is not available'
  return 'No brain found'
}

interface Actions {
  readonly used: BrainInfo | null
  readonly busy: boolean
  readonly problem: string | null
  /** A picked folder that has no notes yet, waiting for the user's yes. */
  readonly emptyPath: string | null
  readonly apply: (body: SetupBrainBody) => void
  readonly choose: () => void
}

function useActions(
  setup: SetupClient,
  find: SetupBrainFind,
  onUsed: (() => void) | undefined,
): Actions {
  const [used, setUsed] = useState<BrainInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [emptyPath, setEmptyPath] = useState<string | null>(null)
  const apply = (body: SetupBrainBody): void => {
    setBusy(true)
    setProblem(null)
    setEmptyPath(null)
    setup.applyBrain(body).then(
      (done) => {
        setUsed(done.brain)
        setBusy(false)
        onUsed?.()
      },
      (error: unknown) => {
        const message = messageOf(error)
        setProblem(message)
        if (body.action === 'adopt' && /no notes/i.test(message)) setEmptyPath(body.path)
        setBusy(false)
      },
    )
  }
  // A brain found by searching is remembered at once; nothing is written into it.
  useEffect(() => {
    if (find.status === 'found' && find.source !== 'settings' && find.brain !== undefined) {
      apply({ action: 'locate', path: find.brain.path })
    }
  }, [])
  const picker = bridge().pickFolder
  const choose = (): void => {
    if (picker === undefined) return
    picker().then(
      (picked) => {
        if (picked !== null) apply({ action: 'adopt', path: picked })
      },
      (error: unknown) => {
        setProblem(messageOf(error))
      },
    )
  }
  return { used, busy, problem, emptyPath, apply, choose }
}

function FinderBody({
  setup,
  find,
  reload,
  onUsed,
  onClose,
  fallback,
}: {
  readonly setup: SetupClient
  readonly find: SetupBrainFind
  readonly reload: () => void
  readonly onUsed?: (() => void) | undefined
  readonly onClose?: (() => void) | undefined
  readonly fallback?: CurrentBrain | undefined
}) {
  const { used, busy, problem, emptyPath, apply, choose } = useActions(setup, find, onUsed)
  const canPick = bridge().pickFolder !== undefined
  const current = used ?? find.brain ?? fallback
  const candidates = find.candidates.filter((item) => item.path !== current?.path)
  return (
    <div class="brain-finder">
      <p class="brain-status" role="status">
        {statusText(find, used, fallback)}
      </p>
      {current !== undefined && <code>{current.path}</code>}
      {find.status === 'unavailable' && (
        <p class="setup-note">
          {find.unavailablePath === undefined ? '' : `${find.unavailablePath}. `}A drive may be
          unplugged. SIRUS will not create a new brain over it.
        </p>
      )}
      {used === null && candidates.length > 0 && (
        <BrainCandidates candidates={candidates} busy={busy} onUse={apply} />
      )}
      <div class="setup-actions">
        {find.status === 'unavailable' && (
          <button type="button" class="pill pill-quiet" onClick={reload}>
            Retry
          </button>
        )}
        {canPick && (
          <button type="button" class="pill pill-quiet" disabled={busy} onClick={choose}>
            Choose folder…
          </button>
        )}
        <button
          type="button"
          class="pill pill-accent"
          disabled={busy}
          onClick={() => {
            apply({ action: 'create', path: find.defaultPath })
          }}
        >
          Create a new brain
        </button>
        {onClose !== undefined && (
          <button type="button" class="pill pill-quiet brain-finder-done" onClick={onClose}>
            Done
          </button>
        )}
      </div>
      {find.syncNote !== undefined && <p class="setup-note">{find.syncNote}</p>}
      {emptyPath !== null && (
        <button
          type="button"
          class="pill pill-quiet"
          onClick={() => {
            apply({ action: 'adopt', path: emptyPath, confirmEmpty: true })
          }}
        >
          Use it anyway
        </button>
      )}
      {problem !== null && (
        <p class="setup-problem" role="alert">
          {problem}
        </p>
      )}
      <p class="setup-note">{ACCESS_NOTE}</p>
    </div>
  )
}

/**
 * Finds the brain on its own (settings, the shared locator, then a scan of Documents), and lets
 * the user pick a candidate, choose a folder, or create a new brain.
 */
export function BrainFinder({
  setup,
  onUsed,
  onClose,
  current,
}: {
  readonly setup: SetupClient
  readonly onUsed?: (() => void) | undefined
  /** Shows a Done button that returns to where the finder was opened from. */
  readonly onClose?: (() => void) | undefined
  /** The brain in use, when the finder opens from a view that already has one. */
  readonly current?: CurrentBrain | undefined
}) {
  const { state, reload } = useAsync(() => setup.brain(true))
  if (state.status === 'loading') {
    return (
      <div class="brain-finder">
        <p class="brain-status" role="status">
          Searching…
        </p>
        <p class="setup-note">{ACCESS_NOTE}</p>
      </div>
    )
  }
  return (
    <Async state={state} onRetry={reload}>
      {(find) => (
        <FinderBody
          setup={setup}
          find={find}
          reload={reload}
          onUsed={onUsed}
          onClose={onClose}
          fallback={current}
        />
      )}
    </Async>
  )
}
