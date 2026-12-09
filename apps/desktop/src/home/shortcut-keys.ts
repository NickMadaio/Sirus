const ALIASES: Readonly<Record<string, string>> = {
  ctrl: 'control',
  control: 'control',
  alt: 'option',
  option: 'option',
  cmd: 'command',
  command: 'command',
  super: 'command',
  meta: 'command',
  commandorcontrol: 'command',
  cmdorctrl: 'command',
  shift: 'shift',
  space: 'space',
}

/** Pure: the keys named by a shortcut string such as `Control+Option+Space`, lower case. */
export function shortcutKeys(shortcut: string): readonly string[] {
  return shortcut
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== '')
    .map((part) => ALIASES[part] ?? part)
}

/** Pure: the headline for the shortcut card, for example `Control + Option + Space`. */
export function shortcutLabel(shortcut: string): string {
  return shortcutKeys(shortcut)
    .map((key) => key.charAt(0).toUpperCase() + key.slice(1))
    .join(' + ')
}

/** The keys the drawn keyboard fragment has a cap for. */
export const FRAGMENT_KEYS: readonly string[] = [
  'shift',
  'z',
  'x',
  'c',
  'v',
  'b',
  'n',
  'm',
  'control',
  'option',
  'command',
  'space',
]

/** Pure: keys of the shortcut that the drawn keyboard fragment has no cap for. */
export function extraKeys(shortcut: string): readonly string[] {
  return shortcutKeys(shortcut).filter((key) => !FRAGMENT_KEYS.includes(key))
}
