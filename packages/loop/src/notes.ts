/** Verb templates for common tool names: `{n}` is the number of calls, `s` its plural. */
const TEMPLATES: Readonly<Record<string, readonly [singular: string, plural: string]>> = {
  read_file: ['Reading a file', 'Reading {n} files'],
  write_file: ['Writing a file', 'Writing {n} files'],
  edit_file: ['Editing a file', 'Editing {n} files'],
  list_dir: ['Listing a folder', 'Listing {n} folders'],
  search: ['Searching', 'Running {n} searches'],
  web_search: ['Searching the web', 'Running {n} web searches'],
  fetch_url: ['Reading a web page', 'Reading {n} web pages'],
  run_command: ['Running a command', 'Running {n} commands'],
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

/** A short card label: the tool name plus its first string argument, e.g. "read file notes.txt". */
export function labelFor(name: string, args: Readonly<Record<string, unknown>>): string {
  const first = Object.values(args).find((value): value is string => typeof value === 'string')
  const base = humanize(name)
  if (first === undefined || first === '') return base
  const short = first.length > MAX_LABEL_VALUE ? `${first.slice(0, MAX_LABEL_VALUE)}…` : first
  return `${base} ${short}`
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
