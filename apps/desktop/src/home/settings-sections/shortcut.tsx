import { useState } from 'preact/hooks'
import { shortcutLabel } from '../shortcut-keys.js'
import { KeyboardFragment } from './keyboard.js'
import type { SectionProps } from './types.js'

/** The chat bar shortcut, drawn on a keyboard. A companion app that owns the bar says so instead. */
export function ShortcutSection({ draft, onChange, claimOwner }: SectionProps) {
  const [editing, setEditing] = useState(false)
  if (claimOwner !== null) {
    return (
      <section class="s-card s-keys">
        <h3 class="s-keys-head">The chat bar is handled by {claimOwner}.</h3>
        <p class="s-blurb s-center">SIRUS's own shortcut is off meanwhile.</p>
      </section>
    )
  }
  return (
    <>
      <section class="s-card s-keys">
        <h3 class="s-keys-head">Press {shortcutLabel(draft.shortcut)}</h3>
        <KeyboardFragment shortcut={draft.shortcut} />
        <p class="s-blurb s-center">
          The chat bar opens over whatever you are doing. Option+Space clashes with ChatGPT, so it
          is not used.
        </p>
        {editing ? (
          <label class="s-field s-keys-edit">
            <span class="s-field-label">Shortcut</span>
            <input
              type="text"
              autoFocus
              data-key-capture=""
              value={draft.shortcut}
              onInput={(event) => {
                onChange({ ...draft, shortcut: event.currentTarget.value })
              }}
            />
            <small>Keys joined with a plus, for example Control+Option+Space.</small>
          </label>
        ) : (
          <button
            type="button"
            class="s-link"
            onClick={() => {
              setEditing(true)
            }}
          >
            Change shortcut
          </button>
        )}
      </section>
    </>
  )
}
