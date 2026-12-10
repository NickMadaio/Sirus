import type { SetupBrainBody, SetupBrainFind } from '@sirus/app-api'
import { BookIcon, FolderIcon } from '../ui/icons.js'
import { StarLit, StarOutline } from '../ui/icons-brand.js'

type Candidate = SetupBrainFind['candidates'][number]

/** A marked brain is used as it is; an unmarked folder is adopted (SIRUS writes its marker). */
export function bodyFor(candidate: Candidate): SetupBrainBody {
  return { action: candidate.kind === 'folder' ? 'adopt' : 'locate', path: candidate.path }
}

function detail(candidate: Candidate): string {
  if (candidate.noteCount === 0 && candidate.lastModifiedMs === 0) return candidate.path
  const notes = `${String(candidate.noteCount)} ${candidate.noteCount === 1 ? 'note' : 'notes'}`
  const changed = new Date(candidate.lastModifiedMs).toLocaleDateString()
  return candidate.kind === 'folder'
    ? `${notes} · changed ${changed} · SIRUS will add a small marker, your notes stay as they are`
    : `${notes} · changed ${changed}`
}

/**
 * Every brain and notes folder the search found, as tiles: the one in use is ticked, the rest
 * connect with one click. A brain another app made is listed the same way as SIRUS's own.
 */
export function BrainCandidates({
  candidates,
  currentPath,
  busy,
  onUse,
}: {
  readonly candidates: readonly Candidate[]
  /** The brain in use, ticked when it is among the candidates. */
  readonly currentPath?: string | undefined
  readonly busy: boolean
  readonly onUse: (body: SetupBrainBody) => void
}) {
  return (
    <ul class="tile-grid" aria-label="Brains found">
      {candidates.map((candidate) => {
        const on = candidate.path === currentPath
        return (
          <li key={candidate.path} class="tile-cell">
            <button
              type="button"
              class={on ? 'tile is-on' : 'tile'}
              disabled={busy || on}
              aria-pressed={on}
              aria-label={`${on ? 'In use: ' : 'Use '}${candidate.name} at ${candidate.path}`}
              onClick={() => {
                onUse(bodyFor(candidate))
              }}
            >
              <span class="tile-icon" aria-hidden="true">
                {candidate.kind === 'folder' ? <FolderIcon size={20} /> : <BookIcon size={20} />}
              </span>
              <span class="tile-text">
                <span class="tile-title">{candidate.name}</span>
                <span class="tile-sub">{detail(candidate)}</span>
                <code class="tile-path">{candidate.path}</code>
              </span>
              <span class="tile-mark" aria-hidden="true">
                {on ? <StarLit size={16} /> : <StarOutline size={16} />}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
