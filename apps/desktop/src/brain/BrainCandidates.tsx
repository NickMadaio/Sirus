import type { SetupBrainBody, SetupBrainFind } from '@sirus/app-api'

type Candidate = SetupBrainFind['candidates'][number]

/** A marked brain is used as it is; an unmarked folder is adopted (SIRUS writes its marker). */
export function bodyFor(candidate: Candidate): SetupBrainBody {
  return { action: candidate.kind === 'folder' ? 'adopt' : 'locate', path: candidate.path }
}

function detail(candidate: Candidate): string {
  const notes = `${String(candidate.noteCount)} ${candidate.noteCount === 1 ? 'note' : 'notes'}`
  const changed = new Date(candidate.lastModifiedMs).toLocaleDateString()
  return candidate.kind === 'folder'
    ? `${notes} · changed ${changed} · SIRUS will add a small marker, your notes stay as they are`
    : `${notes} · changed ${changed}`
}

/** Every brain and notes folder the search found, one click each. */
export function BrainCandidates({
  candidates,
  busy,
  onUse,
}: {
  readonly candidates: readonly Candidate[]
  readonly busy: boolean
  readonly onUse: (body: SetupBrainBody) => void
}) {
  return (
    <ul class="setup-list" aria-label="Brains found">
      {candidates.map((candidate) => (
        <li key={candidate.path} class="setup-row">
          <span class="setup-row-main">
            <strong>{candidate.name}</strong>
            <code>{candidate.path}</code>
            <small>{detail(candidate)}</small>
          </span>
          <button
            type="button"
            class="pill pill-quiet"
            disabled={busy}
            aria-label={`Use ${candidate.name} at ${candidate.path}`}
            onClick={() => {
              onUse(bodyFor(candidate))
            }}
          >
            Use
          </button>
        </li>
      ))}
    </ul>
  )
}
