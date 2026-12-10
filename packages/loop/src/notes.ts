/** Verb templates for common tool names: `{n}` is the number of calls, `s` its plural. */
const TEMPLATES: Readonly<Record<string, readonly [singular: string, plural: string]>> = {
  read_file: ['Reading a file', 'Reading {n} files'],
  write_file: ['Writing a file', 'Writing {n} files'],
  edit_file: ['Editing a file', 'Editing {n} files'],
  list_dir: ['Listing a folder', 'Listing {n} folders'],
  search_files: ['Searching files', 'Running {n} file searches'],
  search: ['Searching', 'Running {n} searches'],
  web_search: ['Searching the web', 'Running {n} web searches'],
  read_page: ['Reading a web page', 'Reading {n} web pages'],
  read_document: ['Reading a document', 'Reading {n} documents'],
  fetch_url: ['Reading a web page', 'Reading {n} web pages'],
  run_shell: ['Running a command', 'Running {n} commands'],
  run_command: ['Running a command', 'Running {n} commands'],
  delete_paths: ['Deleting files', 'Deleting files'],
  get_time: ['Checking the time', 'Checking the time'],
  front_app: ['Checking the front app', 'Checking the front app'],
  running_apps: ['Listing open apps', 'Listing open apps'],
  system_status: ['Checking the system', 'Checking the system'],
  find_files: ['Finding files', 'Running {n} file searches'],
  look_at_screen: ['Looking at the screen', 'Looking at the screen'],
  recall: ['Searching your notes', 'Running {n} note searches'],
  read_note: ['Reading a note', 'Reading {n} notes'],
  remember: ['Saving a note', 'Saving {n} notes'],
  update_note: ['Updating a note', 'Updating {n} notes'],
}

const humanize = (name: string): string => name.replace(/[_.-]+/g, ' ').trim()

/** One templated line for a group of calls to the same tool; the model writes none of it. */
export function noteForTool(name: string, count: number): string {
  const template = TEMPLATES[name]
  if (template === undefined) {
    return count === 1
      ? `Using ${humanize(name)}…`
      : `Using ${humanize(name)} (${String(count)} times)…`
  }
  const text = count === 1 ? template[0] : template[1].replace('{n}', String(count))
  return `${text}…`
}

/** Names of the called tools with how many times each, in first-seen order. */
export function countByName(names: readonly string[]): readonly (readonly [string, number])[] {
  const counts = names.reduce(
    (map, name) => new Map([...map, [name, (map.get(name) ?? 0) + 1]]),
    new Map<string, number>(),
  )
  return [...counts]
}

/** The progress line for one step's calls, e.g. "Reading 3 files…". */
export function progressNote(names: readonly string[]): string {
  return countByName(names)
    .map(([name, count]) => noteForTool(name, count))
    .join(' ')
}

const MAX_LABEL_VALUE = 48

/** How a card reads while a tool runs: a verb phrase, the argument it is about, and a fallback. */
interface LabelRule {
  readonly verb: string
  readonly arg?: string
  /** What to say when the argument is missing. */
  readonly bare: string
}

const LABELS: Readonly<Record<string, LabelRule>> = {
  read_file: { verb: 'Reading', arg: 'path', bare: 'Reading a file' },
  read_document: { verb: 'Reading', arg: 'path', bare: 'Reading a document' },
  write_file: { verb: 'Writing', arg: 'path', bare: 'Writing a file' },
  edit_file: { verb: 'Editing', arg: 'path', bare: 'Editing a file' },
  list_dir: { verb: 'Listing', arg: 'path', bare: 'Listing the working folder' },
  search_files: { verb: 'Searching files for', arg: 'pattern', bare: 'Searching files' },
  web_search: { verb: 'Searching the web for', arg: 'query', bare: 'Searching the web' },
  read_page: { verb: 'Reading', arg: 'url', bare: 'Reading a web page' },
  run_shell: { verb: 'Running', arg: 'command', bare: 'Running a command' },
  delete_paths: { verb: 'Deleting', arg: 'paths', bare: 'Deleting files' },
  get_time: { verb: 'Checking the time', bare: 'Checking the time' },
  front_app: { verb: 'Checking the front app', bare: 'Checking the front app' },
  running_apps: { verb: 'Listing open apps', bare: 'Listing open apps' },
  system_status: { verb: 'Checking the system', bare: 'Checking the system' },
  find_files: { verb: 'Finding files for', arg: 'query', bare: 'Finding files' },
  look_at_screen: { verb: 'Looking at the screen', bare: 'Looking at the screen' },
  recall: { verb: 'Searching your notes for', arg: 'query', bare: 'Searching your notes' },
  read_note: { verb: 'Reading note', arg: 'path', bare: 'Reading a note' },
  remember: { verb: 'Saving a note', bare: 'Saving a note' },
  update_note: { verb: 'Updating', arg: 'path', bare: 'Updating a note' },
}

const shorten = (value: string): string =>
  value.length > MAX_LABEL_VALUE ? `${value.slice(0, MAX_LABEL_VALUE)}…` : value

function argText(value: unknown): string | undefined {
  if (typeof value === 'string') return value === '' ? undefined : value
  if (!Array.isArray(value)) return undefined
  const names = value.filter((item): item is string => typeof item === 'string' && item !== '')
  return names.length === 0 ? undefined : names.join(', ')
}

/**
 * A short card label saying what is happening, e.g. "Reading notes.txt" or "Searching the web for
 * rust". A tool with no known wording gets its name plus its first string argument.
 */
export function labelFor(name: string, args: Readonly<Record<string, unknown>>): string {
  const rule = LABELS[name]
  if (rule !== undefined) {
    const value = rule.arg === undefined ? undefined : argText(args[rule.arg])
    return value === undefined ? rule.bare : `${rule.verb} ${shorten(value)}`
  }
  const first = Object.values(args).find((value): value is string => typeof value === 'string')
  const base = humanize(name)
  return first === undefined || first === '' ? base : `${base} ${shorten(first)}`
}

const MAX_SUMMARY = 160

/** First line of a tool's output, cut short, for the result card. */
export function summarizeContent(content: string): string {
  const line =
    content
      .split('\n')
      .find((candidate) => candidate.trim() !== '')
      ?.trim() ?? ''
  if (line === '') return '(no output)'
  return line.length > MAX_SUMMARY ? `${line.slice(0, MAX_SUMMARY)}…` : line
}
