const ACTIONS = [
  'set', 'change', 'turn', 'toggle', 'enable', 'disable', 'adjust', 'configure', 'switch',
  'open', 'launch', 'quit', 'close', 'click', 'press', 'select', 'choose', 'pick', 'navigate',
  'play', 'pause', 'mute', 'unmute', 'increase', 'decrease', 'raise', 'lower', 'use', 'update',
  'go to', 'go into',
] // prettier-ignore

const MIN_NAME_CHARS = 2
const MAX_NAMES = 2_000
const GAP = String.raw`[^.?!\n]{0,60}?`
const APOSTROPHE = `['’]`
const PREPOSITION = String.raw`(?:in|on|inside|within|using|with|from|via|to)`
const ACTION = String.raw`\b(?:${ACTIONS.join('|')})\b`

/** Not the start of a file name or of the product's code or CLI: "Claude code", "notes.md". */
const NAME_END = String.raw`(?![\w./-])(?!\s+(?:code|cli)\b)`

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

function patternsFor(name: string): readonly RegExp[] {
  const app = escapeRegExp(name)
  return [
    new RegExp(`${ACTION}${GAP}\\b${PREPOSITION} (?:the |my )?${app}${NAME_END}`, 'iu'),
    new RegExp(`${ACTION}${GAP}(?<!\\w)${app}${APOSTROPHE}s\\b`, 'iu'),
    new RegExp(`\\b(?:open|launch|quit|switch to|go to) (?:the |my )?${app}${NAME_END}`, 'iu'),
  ]
}

/**
 * Whether the request asks to operate one of these apps ("change the theme in Spotify", "set
 * Claude's effort to max"). The names are the apps on this machine, given by the caller; an app
 * has to be named together with something to do, so a question about it does not count. Pure.
 */
export function mentionsApp(text: string, appNames: readonly string[]): boolean {
  const lower = text.toLowerCase()
  const named = appNames
    .map((name) => name.trim())
    .filter((name) => name.length >= MIN_NAME_CHARS && lower.includes(name.toLowerCase()))
  return named.slice(0, MAX_NAMES).some((name) => patternsFor(name).some((re) => re.test(text)))
}
