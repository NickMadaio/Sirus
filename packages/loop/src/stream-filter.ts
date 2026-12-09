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
  /**
   * True when what was shown so far was not the reply after all (reasoning that a `</think>`
   * closed): drop it, and show `text` in its place.
   */
  readonly restart?: true
}

export interface ContentFilter {
  feed(chunk: string): FilterStep
  /** The stream ended: any text held back in case it was a tag, which it was not. */
  finish(): string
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

interface Scanned {
  readonly text: string
  readonly state: PlainState
  readonly restart: boolean
}

/**
 * Take `<think>` blocks out of the text. A `</think>` with no opening before it means everything
 * so far was reasoning (a template that opens the block itself): that is a restart.
 */
function scanThinkTags(state: PlainState, chunk: string): Scanned {
  let buffer = state.held + chunk
  let inThink = state.inThink
  let text = ''
  let restart = false
  for (;;) {
    if (inThink) {
      const at = buffer.indexOf(CLOSE)
      if (at < 0) {
        const held = buffer.slice(buffer.length - partialTail(buffer, CLOSE))
        return { text, restart, state: { ...state, inThink, held } }
      }
      buffer = buffer.slice(at + CLOSE.length)
      inThink = false
      continue
    }
    const open = buffer.indexOf(OPEN)
    const close = buffer.indexOf(CLOSE)
    if (close >= 0 && (open < 0 || close < open)) {
      text = ''
      restart = true
      buffer = buffer.slice(close + CLOSE.length)
    } else if (open >= 0) {
      text += buffer.slice(0, open)
      buffer = buffer.slice(open + OPEN.length)
      inThink = true
    } else {
      const keep = Math.max(partialTail(buffer, OPEN), partialTail(buffer, CLOSE))
      const cut = buffer.length - keep
      const held = buffer.slice(cut)
      return { text: text + buffer.slice(0, cut), restart, state: { ...state, inThink, held } }
    }
  }
}

function plainFilter(state: PlainState): ContentFilter {
  return {
    feed(chunk) {
      const scanned = scanThinkTags(state, chunk)
      const fresh = scanned.restart || !state.started
      const text = fresh ? scanned.text.trimStart() : scanned.text
      const started = (state.started && !scanned.restart) || text !== ''
      const next = plainFilter({ ...scanned.state, started })
      return scanned.restart ? { text, next, restart: true } : { text, next }
    },
    finish() {
      if (state.inThink) return ''
      return state.started ? state.held : state.held.trimStart()
    },
  }
}

const ANSWER_KEY = /"answer"\s*:\s*"/
const FINAL_ACTION = /"action"\s*:\s*"final"/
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

/**
 * The decoded `answer` of a reply that is still being written. Empty for a tool call, and until
 * the reply has said `"action":"final"`: an answer written before its action could still turn out
 * to be a call's note.
 */
function answerSoFar(raw: string): string {
  const key = ANSWER_KEY.exec(raw)
  if (key === null || !FINAL_ACTION.test(raw)) return ''
  const before = raw.slice(0, key.index)
  if (TOOL_SIGNS.some((sign) => sign.test(before))) return ''
  return decodeJsonString(raw.slice(key.index + key[0].length))
}

const FRESH: PlainState = { inThink: false, held: '', started: false }

/** The JSON is read after `<think>` blocks are taken out, so a thought cannot pose as the reply. */
function jsonAnswerFilter(raw: string, shown: number, think: PlainState): ContentFilter {
  return {
    feed(chunk) {
      const scanned = scanThinkTags(think, chunk)
      const next = (scanned.restart ? '' : raw) + scanned.text
      const answer = answerSoFar(next)
      const text = answer.slice(scanned.restart ? 0 : shown)
      const filter = jsonAnswerFilter(next, answer.length, scanned.state)
      return scanned.restart ? { text, next: filter, restart: true } : { text, next: filter }
    },
    finish: () => '',
  }
}

const NOTHING: ContentFilter = { feed: () => ({ text: '', next: NOTHING }), finish: () => '' }

export function filterFor(kind: StreamKind): ContentFilter {
  if (kind === 'none') return NOTHING
  if (kind === 'jsonAnswer') return jsonAnswerFilter('', 0, FRESH)
  return plainFilter(FRESH)
}
