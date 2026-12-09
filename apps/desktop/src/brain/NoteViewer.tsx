import type { BrainNote, BrainNoteItem } from '@sirus/app-api'
import { Markdown } from '../ui/MarkdownView.js'
import { agoText, linkResolver } from './brain-model.js'

interface Props {
  readonly note: BrainNote
  readonly backlinks: readonly BrainNoteItem[]
  readonly now: number
  readonly onOpen: (path: string) => void
}

/** One note, read-only: its Markdown (never raw HTML), tags, and the notes that link to it. */
export function NoteViewer({ note, backlinks, now, onOpen }: Props) {
  return (
    <article class="note" aria-label={note.title}>
      <header class="note-head">
        <h2 class="note-title">{note.title}</h2>
        <p class="note-meta">
          <code>{note.path}</code> · changed {agoText(note.modifiedMs, now)}
        </p>
        {note.tags.length > 0 && (
          <ul class="note-tags" aria-label="Tags">
            {note.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        )}
      </header>
      <Markdown source={note.body} links={linkResolver(note, onOpen)} />
      {note.truncated && <p class="note-cut">This note is long, so only the start is shown.</p>}
      <section class="backlinks" aria-label="Backlinks">
        <h3 class="caption">Linked from</h3>
        {backlinks.length === 0 ? (
          <p class="note-none">No other note links here.</p>
        ) : (
          <ul>
            {backlinks.map((link) => (
              <li key={link.path}>
                <button
                  type="button"
                  class="link-btn"
                  onClick={() => {
                    onOpen(link.path)
                  }}
                >
                  {link.title}
                </button>
                <span class="note-path">{link.path}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  )
}
