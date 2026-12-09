import type { BrainClient, BrainNoteItem, SetupClient } from '@sirus/app-api'
import { useState } from 'preact/hooks'
import { SearchIcon } from '../ui/icons.js'
import { bridge } from '../ui/bridge.js'
import { Thinking } from '../ui/Thinking.js'
import { folderOf, noteCountText } from './brain-model.js'
import { BrainFinder } from './BrainFinder.js'
import { NoteViewer } from './NoteViewer.js'
import { useBrain } from './use-brain.js'

interface Props {
  readonly client: BrainClient
  /** The setup calls the brain finder uses: search, apply. */
  readonly setup: SetupClient
}

function NoteList({
  notes,
  selected,
  onOpen,
}: {
  readonly notes: readonly BrainNoteItem[]
  readonly selected: string | undefined
  readonly onOpen: (path: string) => void
}) {
  return (
    <ul class="note-list">
      {notes.map((item) => (
        <li key={item.path}>
          <button
            type="button"
            class={item.path === selected ? 'note-row note-row-on' : 'note-row'}
            aria-current={item.path === selected ? 'true' : undefined}
            onClick={() => {
              onOpen(item.path)
            }}
          >
            <span class="note-row-title">{item.title}</span>
            <span class="note-row-sub">{item.snippet ?? folderOf(item.path)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The brain, read-only: search, the list of notes, and a note viewer with backlinks. */
export function BrainView({ client, setup }: Props) {
  const brain = useBrain(client)
  const [changing, setChanging] = useState(false)
  const { info } = brain
  const openFolder = bridge().openBrainFolder

  if (brain.loading) {
    return (
      <div class="brain-empty">
        <Thinking label="Reading the brain" />
      </div>
    )
  }
  if (!info?.available) {
    return (
      <section class="brain-empty" aria-label="Brain">
        <span class="star-ring star-ring-lg" aria-hidden="true">
          <span class="star-dot" />
        </span>
        <h2>No brain yet</h2>
        <p>{info?.reason ?? brain.problem ?? 'The brain could not be read.'}</p>
        <p class="brain-empty-hint">
          A brain is a folder of notes SIRUS can read. SIRUS looks for one on its own, or you can
          choose a folder or create a new one.
        </p>
        <BrainFinder setup={setup} onUsed={brain.reload} />
      </section>
    )
  }
  return (
    <section class="brain" aria-label="Brain">
      <header class="brain-head">
        <div class="brain-where">
          <code>{info.path}</code>
          <span>
            {noteCountText(info.noteCount)}
            {info.readOnly ? ' · read-only' : ''}
          </span>
        </div>
        <div class="brain-actions">
          {openFolder !== undefined && (
            <button
              type="button"
              class="pill pill-quiet"
              onClick={() => {
                void openFolder().catch(() => undefined)
              }}
            >
              Open brain folder
            </button>
          )}
          <button
            type="button"
            class="pill pill-quiet"
            aria-expanded={changing}
            onClick={() => {
              setChanging(!changing)
            }}
          >
            Change brain
          </button>
        </div>
      </header>
      {changing && (
        <BrainFinder
          setup={setup}
          current={{ path: info.path }}
          onClose={() => {
            setChanging(false)
          }}
          onUsed={() => {
            setChanging(false)
            brain.reload()
          }}
        />
      )}
      {brain.problem !== null && (
        <p class="setup-problem" role="alert">
          {brain.problem}
        </p>
      )}
      {!changing && (
        <div class="brain-body">
          <div class="brain-side">
            <label class="brain-search">
              <SearchIcon size={13} />
              <input
                type="search"
                placeholder="Search notes"
                aria-label="Search notes"
                value={brain.query}
                onInput={(event) => {
                  brain.setQuery(event.currentTarget.value)
                }}
              />
            </label>
            {brain.notes.length === 0 ? (
              <p class="side-empty">
                {brain.query === '' ? 'No notes yet.' : 'Nothing matches that search.'}
              </p>
            ) : (
              <NoteList notes={brain.notes} selected={brain.note?.path} onOpen={brain.open} />
            )}
          </div>
          <div class="brain-note">
            {brain.note === null ? (
              <p class="note-none">Pick a note to read it.</p>
            ) : (
              <NoteViewer
                note={brain.note}
                backlinks={brain.backlinks}
                now={Date.now()}
                onOpen={brain.open}
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}
