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
/** What a person has of an app: "my Claude session", "my Safari window". */
const OWNED_THING = String.raw`(?=\s+(?:session|window|chat|tab|conversation|instance)\b)`
const PREPOSITION = String.raw`(?:in|on|inside|within|using|via)`
const ACTION = String.raw`\b(?:${ACTIONS.join('|')})\b`
const DIRECT = String.raw`\b(?:open|launch|quit|close|switch to|go to|go into|get into|jump into|head into|set|change|adjust|configure)`
/** A sentence that opens with the app and then says what to do there: "In Claude, change...". */
const OPENER = String.raw`(?:^|[.!?]\s+)(?:(?:so|ok|okay|now|hey)[, ]+)?`
const THEN_ACTION = String.raw`(?:please |can you |could you )?${ACTION}`

/** Not the start of a file name or of the product's code or CLI: "Claude code", "notes.md". */
const NAME_END = String.raw`(?!\w)(?![/-])(?!\.\w)(?!\s+(?:code|cli)\b)`
/** The name ends its clause: the end, punctuation, or a word that starts the next part. */
const CLAUSE_END = String.raw`(?=\s*(?:$|[.,;:!?)\n])|\s+(?:and|then|to|so|now|please|again|app|application)\b)`
/** A stricter end for names that are also common words: the end or punctuation only. */
const STANDALONE_END = String.raw`(?=\s*(?:$|[.,;:!?)\n]))`
const APP_SUFFIX = String.raw`(?=\s+(?:app|application)\b)`

/** App names that are also ordinary words: they need an "app" suffix, a possessive or exact case. */
const COMMON_WORD_APPS: ReadonlySet<string> = new Set(
  [
    'mail', 'news', 'home', 'notes', 'books', 'tips', 'photos', 'music', 'maps', 'clock', 'stocks',
    'weather', 'preview', 'terminal', 'contacts', 'messages', 'passwords', 'journal', 'shortcuts',
    'calendar', 'reminders', 'freeform', 'podcasts', 'tv', 'settings', 'system settings',
  ],
) // prettier-ignore

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

interface Pattern {
  readonly re: RegExp
  /** The name must be written exactly as the app is named. */
  readonly exactCase: boolean
}

function patternsFor(name: string): readonly Pattern[] {
  const app = `(?<app>${escapeRegExp(name)})`
  const common = COMMON_WORD_APPS.has(name.toLowerCase())
  const lead = `(?:the |my )?${app}${NAME_END}`
  const build = (body: string, exactCase: boolean): Pattern => ({
    re: new RegExp(body, 'iu'),
    exactCase,
  })
  const possessive = `${ACTION}${GAP}(?<!\\w)${app}${APOSTROPHE}s\\b`
  const owned = `${ACTION}${GAP}\\b(?:(?:of|for|in|on|to) )?my ${app}${OWNED_THING}`
  if (common) {
    return [
      build(`${ACTION}${GAP}\\b${PREPOSITION} ${lead}${APP_SUFFIX}`, false),
      build(`${DIRECT} ${lead}${APP_SUFFIX}`, false),
      build(`${ACTION}${GAP}\\b${PREPOSITION} ${lead}${STANDALONE_END}`, true),
      build(`${DIRECT} ${lead}${STANDALONE_END}`, true),
      build(possessive, true),
      build(owned, true),
      build(`${OPENER}${PREPOSITION} ${lead}\\s*,\\s*${THEN_ACTION}`, true),
    ]
  }
  return [
    build(`${ACTION}${GAP}\\b${PREPOSITION} ${lead}${CLAUSE_END}`, false),
    build(possessive, false),
    build(owned, false),
    build(`${DIRECT} ${lead}${CLAUSE_END}`, false),
    build(`${OPENER}${PREPOSITION} ${lead}\\s*,?\\s+${THEN_ACTION}`, false),
  ]
}

function matches(text: string, name: string, pattern: Pattern): boolean {
  const found = pattern.re.exec(text)
  if (found === null) return false
  return !pattern.exactCase || found.groups?.app === name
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
  return named
    .slice(0, MAX_NAMES)
    .some((name) => patternsFor(name).some((pattern) => matches(text, name, pattern)))
}
