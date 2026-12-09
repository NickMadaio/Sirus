/**
 * What of a model's streamed text a person may watch while it is still being written. Each mode
 * says how its text reads (`StreamKind`); a filter turns the raw pieces into just the visible
 * part. Filters are values: `feed` returns the next filter and never changes the one it was
 * called on.
 */
export type StreamKind = 'plain' | 'jsonAnswer' | 'none'

export interface FilterStep {
  /** The newly visible text (possibly empty). */
  readonly text: string
  readonly next: ContentFilter
}

export interface ContentFilter {
  feed(chunk: string): FilterStep
}

const OPEN = '<think>'
const CLOSE = '</think>'

/** Length of the longest tail of `text` that starts `tag` (and is not all of it). */
function partialTail(text: string, tag: string): number {
  const most = Math.min(text.length, tag.length - 1)
  for (let size = most; size > 0; size -= 1) {
    if (tag.startsWith(text.slice(text.length - size))) return size
  }
  return 0
}

interface PlainState {
  readonly inThink: boolean
  /** Text that might be the start of a tag, kept until the next chunk settles it. */
  readonly held: string
  /** Whether any visible text was let through (leading blank space is dropped until then). */
  readonly started: boolean
}

function scanThinkTags(state: PlainState, chunk: string): { text: string; state: PlainState } {
  let buffer = state.held + chunk
  let inThink = state.inThink
  let text = ''
  for (;;) {
    const tag = inThink ? CLOSE : OPEN
    const at = buffer.indexOf(tag)
    if (at >= 0) {
      if (!inThink) text += buffer.slice(0, at)
      buffer = buffer.slice(at + tag.length)
      inThink = !inThink
      continue
    }
    const keep = partialTail(buffer, tag)
    const cut = buffer.length - keep
    if (!inThink) text += buffer.slice(0, cut)
    return { text, state: { inThink, held: buffer.slice(cut), started: state.started } }
  }
}

function plainFilter(state: PlainState): ContentFilter {
  return {
    feed(chunk) {
      const scanned = scanThinkTags(state, chunk)
      const text = state.started ? scanned.text : scanned.text.trimStart()
      const started = state.started || text !== ''
      return { text, next: plainFilter({ ...scanned.state, started }) }
    },
  }
}

const ANSWER_KEY = /"answer"\s*:\s*"/
const TOOL_SIGNS = [/"action"\s*:\s*"tool"/, /"arguments"\s*:/]
const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  n: '\n',
  t: '\t',
  r: '\r',
  b: '\b',
  f: '\f',
  '"': '"',
  '\\': '\\',
  '/': '/',
}

/** The part of a JSON string body that is complete so far, unescaped. */
function decodeJsonString(raw: string): string {
  let out = ''
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw.charAt(index)
    if (char === '"') return out
    if (char !== '\\') {
      out += char
      continue
    }
    const next = raw.charAt(index + 1)
    if (next === '') return out
    if (next === 'u') {
      const hex = raw.slice(index + 2, index + 6)
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) return out
      out += String.fromCharCode(Number.parseInt(hex, 16))
      index += 5
    } else {
      out += SIMPLE_ESCAPES[next] ?? next
      index += 1
    }
  }
  return out
}

/** The decoded `answer` of a reply that is still being written; empty for a tool call. */
function answerSoFar(raw: string): string {
  const key = ANSWER_KEY.exec(raw)
  if (key === null) return ''
  const before = raw.slice(0, key.index)
  if (TOOL_SIGNS.some((sign) => sign.test(before))) return ''
  return decodeJsonString(raw.slice(key.index + key[0].length))
}

function jsonAnswerFilter(raw: string, shown: number): ContentFilter {
  return {
    feed(chunk) {
      const next = raw + chunk
      const answer = answerSoFar(next)
      return { text: answer.slice(shown), next: jsonAnswerFilter(next, answer.length) }
    },
  }
}

const NOTHING: ContentFilter = { feed: () => ({ text: '', next: NOTHING }) }

export function filterFor(kind: StreamKind): ContentFilter {
  if (kind === 'none') return NOTHING
  if (kind === 'jsonAnswer') return jsonAnswerFilter('', 0)
  return plainFilter({ inThink: false, held: '', started: false })
}
