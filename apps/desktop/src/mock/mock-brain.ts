import {
  AppApiError,
  wikiTargetKey,
  type BrainClient,
  type BrainNote,
  type BrainNoteItem,
} from '@sirus/app-api'

interface SampleNote {
  readonly path: string
  readonly tags: readonly string[]
  readonly body: string
}

const SAMPLE: readonly SampleNote[] = [
  {
    path: 'Projects/Embedding Models.md',
    tags: ['research'],
    body: [
      '# Embedding models',
      'Which local embedding model should index my notes? See [[Facts]] for what I prefer, and [[Retrieval basics|how retrieval works]].',
      '## Candidates',
      '- nomic-embed-text: small and quick',
      '- mxbai-embed-large: better recall, slower',
    ].join('\n\n'),
  },
  {
    path: 'Agents/Facts.md',
    tags: ['facts'],
    body: '# Facts\n\n- I prefer short answers with sources.\n- My notes live in plain Markdown.',
  },
  {
    path: 'Reference/Retrieval basics.md',
    tags: ['reference'],
    body: '# Retrieval basics\n\nRetrieval means finding the notes that matter before the model answers. Good embedding models make that cheap. Back to [[Embedding Models]].',
  },
  {
    path: 'Inbox/Reading list.md',
    tags: [],
    body: '# Reading list\n\n- A benchmark of open embedding models\n- [[Retrieval basics]]',
  },
]

const LINK = /\[\[([^\]\n]+?)\]\]/g
const HOUR = 3_600_000

function titleOf(note: SampleNote): string {
  return /^# (.+)$/m.exec(note.body)?.[1] ?? note.path
}

function resolver(): (target: string) => string | null {
  const byName = new Map(
    SAMPLE.map((n) => [n.path.replace(/\.md$/, '').split('/').pop()?.toLowerCase() ?? '', n.path]),
  )
  const byPath = new Map(SAMPLE.map((n) => [n.path.replace(/\.md$/, '').toLowerCase(), n.path]))
  return (target) => byPath.get(target) ?? byName.get(target.split('/').pop() ?? target) ?? null
}

function linksOf(note: SampleNote): BrainNote['links'] {
  const resolve = resolver()
  const targets = [...note.body.matchAll(LINK)].map((m) => wikiTargetKey(m[1] ?? ''))
  return [...new Set(targets)].map((target) => ({ target, path: resolve(target) }))
}

const item = (note: SampleNote, extra: Partial<BrainNoteItem> = {}): BrainNoteItem => ({
  path: note.path,
  title: titleOf(note),
  ...extra,
})

function snippetOf(note: SampleNote, word: string): string {
  const at = note.body.toLowerCase().indexOf(word)
  return note.body.slice(Math.max(0, at - 30), at + 60).replaceAll('\n', ' ')
}

/** A small in-memory brain for `?mock`: the same `BrainClient` surface as the real core. */
export function createMockBrain(now: () => number = Date.now): BrainClient {
  const modified = (index: number): number => now() - (index + 1) * HOUR
  const find = (path: string): SampleNote => {
    if (path.includes('..') || path.startsWith('/') || path.startsWith('.brain')) {
      throw new AppApiError('outside_brain', `"${path}" is outside the brain.`, 403)
    }
    const note = SAMPLE.find((n) => n.path === path)
    if (note === undefined) throw new AppApiError('not_found', `No note at ${path}.`, 404)
    return note
  }
  return {
    info: () =>
      Promise.resolve({
        available: true as const,
        path: '~/Documents/Brain',
        noteCount: SAMPLE.length,
        readOnly: false,
      }),
    notes: ({ q, limit } = {}) => {
      const word = (q ?? '').trim().toLowerCase()
      const hits = SAMPLE.map((note, index) => ({ note, index })).filter(
        ({ note }) =>
          word === '' ||
          `${titleOf(note)} ${note.body} ${note.tags.join(' ')}`.toLowerCase().includes(word),
      )
      const notes = hits
        .slice(0, limit ?? 200)
        .map(({ note, index }) =>
          word === ''
            ? item(note, { modifiedMs: modified(index) })
            : item(note, { snippet: snippetOf(note, word) }),
        )
      return Promise.resolve({ notes })
    },
    note: (path) =>
      Promise.resolve().then(() => {
        const note = find(path)
        return {
          path: note.path,
          title: titleOf(note),
          tags: [...note.tags],
          body: note.body,
          truncated: false,
          modifiedMs: modified(SAMPLE.indexOf(note)),
          links: [...linksOf(note)],
        }
      }),
    backlinks: (path) =>
      Promise.resolve().then(() => {
        const target = find(path)
        const notes = SAMPLE.filter(
          (n) => n !== target && linksOf(n).some((link) => link.path === target.path),
        ).map((n) => item(n))
        return { notes }
      }),
  }
}
