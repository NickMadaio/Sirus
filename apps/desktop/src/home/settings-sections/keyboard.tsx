import { shortcutKeys } from '../shortcut-keys.js'

interface KeyProps {
  readonly id: string
  readonly label: string
  readonly lit: ReadonlySet<string>
  readonly wide?: 'mod' | 'space' | 'shift'
}

function Key({ id, label, lit, wide }: KeyProps) {
  const classes = ['kcap', wide === undefined ? '' : `kcap-${wide}`, lit.has(id) ? 'is-lit' : '']
  return <span class={classes.filter((c) => c !== '').join(' ')}>{label}</span>
}

const LETTERS = ['z', 'x', 'c', 'v', 'b', 'n', 'm'] as const

/** A small drawn keyboard fragment; the keys in the shortcut light up in pale gold. */
export function KeyboardFragment({ shortcut }: { readonly shortcut: string }) {
  const keys = shortcutKeys(shortcut)
  const lit = new Set(keys)
  const extras = keys.filter(
    (key) => !['shift', 'control', 'option', 'command', 'space', ...LETTERS].includes(key),
  )
  return (
    <div class="kboard" role="img" aria-label={`Keyboard with ${keys.join(', ')} highlighted`}>
      <div class="krow">
        <Key id="shift" label="shift" lit={lit} wide="shift" />
        {LETTERS.map((letter) => (
          <Key key={letter} id={letter} label={letter} lit={lit} />
        ))}
        {extras.map((extra) => (
          <Key key={extra} id={extra} label={extra} lit={lit} wide="mod" />
        ))}
      </div>
      <div class="krow">
        <Key id="control" label="control" lit={lit} wide="mod" />
        <Key id="option" label="option" lit={lit} wide="mod" />
        <Key id="command" label="command" lit={lit} wide="mod" />
        <Key id="space" label="space" lit={lit} wide="space" />
        <Key id="right-command" label="command" lit={lit} wide="mod" />
        <Key id="right-option" label="option" lit={lit} wide="mod" />
      </div>
    </div>
  )
}
