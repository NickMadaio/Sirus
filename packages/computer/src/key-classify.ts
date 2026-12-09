import type { SensitiveCategory } from './sensitive-actions.js'

const MODIFIERS: Readonly<Record<string, string>> = {
  cmd: 'cmd',
  command: 'cmd',
  meta: 'cmd',
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  opt: 'alt',
  option: 'alt',
  shift: 'shift',
  fn: 'fn',
}

const NAVIGATION: ReadonlySet<string> = new Set([
  'up',
  'down',
  'left',
  'right',
  'uparrow',
  'downarrow',
  'leftarrow',
  'rightarrow',
  'pageup',
  'pagedown',
  'home',
  'end',
])

/** Keys that cannot send, delete or submit anything: allowed with no modifiers, or shift. */
const SAFE_KEYS: ReadonlySet<string> = new Set(['tab', 'escape', 'esc'])

/** The only shortcuts allowed without asking. Everything else is unknown, so it asks. */
const SAFE_SHORTCUTS: ReadonlySet<string> = new Set([
  'cmd+a',
  'cmd+c',
  'cmd+f',
  'cmd+z',
  'cmd+shift+z',
  'cmd+shift+f',
])

export interface ParsedKey {
  readonly modifiers: readonly string[]
  readonly key: string
}

/** Split on `+`, `-` and spaces. Names such as "page down" or "page-up" join into one key. */
export function parseKey(raw: string): ParsedKey {
  const parts = raw
    .normalize('NFKC')
    .toLowerCase()
    .split(/[\s+-]+/)
    .filter((part) => part !== '')
  const modifiers = parts.flatMap((part) => MODIFIERS[part] ?? [])
  const key = parts.filter((part) => MODIFIERS[part] === undefined).join('')
  return { modifiers: [...new Set(modifiers)].sort(), key }
}

function isSafe({ modifiers, key }: ParsedKey): boolean {
  const extras = modifiers.filter((m) => m !== 'shift' && m !== 'alt')
  if (SAFE_KEYS.has(key))
    return modifiers.length === 0 || (key === 'tab' && modifiers.join() === 'shift')
  if (NAVIGATION.has(key)) return extras.length === 0
  const combo = [
    ...modifiers.filter((m) => m === 'cmd'),
    ...modifiers.filter((m) => m === 'shift'),
    key,
  ]
  return modifiers.every((m) => m === 'cmd' || m === 'shift') && SAFE_SHORTCUTS.has(combo.join('+'))
}

/** Is this key safe to press without asking? Only a short allowlist is; anything else asks. */
export function categoryOfKey(raw: string): SensitiveCategory | undefined {
  const parsed = parseKey(raw)
  if (isSafe(parsed)) return undefined
  if (parsed.key === 'return' || parsed.key === 'enter') return 'submit'
  if (['delete', 'backspace', 'forwarddelete'].includes(parsed.key)) return 'delete'
  return 'key'
}
