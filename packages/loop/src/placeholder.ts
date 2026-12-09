/**
 * Placeholders a small model writes instead of real arguments (S1 section 3.2):
 * `{...}`, `...`, `…` and `<value>`-style slots. A repair may only re-shape what
 * the model wrote, so a call that holds one goes back to the model as an error.
 */

const ELLIPSIS = String.raw`(?:\.{3}|…)`
const SLOT_WORDS =
  'value|string|number|text|name|path|arg|args|argument|arguments|your|here|todo|placeholder|insert|param|parameter'

/** A whole value that is only a placeholder. */
const PLACEHOLDER_VALUE = new RegExp(
  `^\\s*(?:${ELLIPSIS}|\\{\\s*${ELLIPSIS}\\s*\\}|\\[\\s*${ELLIPSIS}\\s*\\]|<[^<>\\n]*(?:${SLOT_WORDS})[^<>\\n]*>)\\s*$`,
  'i',
)

/** An arguments field in text whose body is a placeholder: `"arguments": {...}`, `args: ...`. */
const PLACEHOLDER_ARGUMENTS = new RegExp(
  `["']?(?:arguments|args|parameters|input)["']?\\s*[:=]\\s*["']?(?:${ELLIPSIS}|\\{\\s*(?:${ELLIPSIS}|<[^<>\\n]{1,40}>)\\s*\\}|<[^<>\\n]{1,40}>)`,
  'i',
)

export const isPlaceholderValue = (value: unknown): boolean =>
  typeof value === 'string' && PLACEHOLDER_VALUE.test(value)

const join = (path: string | undefined, key: string): string =>
  path === undefined ? key : `${path}.${key}`

/** The path of the first placeholder in a parsed arguments value, or undefined. */
export function findPlaceholder(value: unknown, path?: string): string | undefined {
  if (isPlaceholderValue(value)) return path ?? 'arguments'
  if (Array.isArray(value)) {
    return value
      .map((item, index) => findPlaceholder(item, join(path, String(index))))
      .find((found) => found !== undefined)
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value)
      .map(([key, item]) => findPlaceholder(item, join(path, key)))
      .find((found) => found !== undefined)
  }
  return undefined
}

/**
 * Does this text look like a tool call whose arguments were left as a placeholder?
 * It must name an offered tool, so ordinary prose with a literal `{...}` is not caught.
 */
export function hasPlaceholderCall(text: string, offered: readonly string[]): boolean {
  return PLACEHOLDER_ARGUMENTS.test(text) && offered.some((name) => text.includes(name))
}

export const PLACEHOLDER_REASON =
  'the tool call held a placeholder such as {...} or <value> instead of real arguments'
