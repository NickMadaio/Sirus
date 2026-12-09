import type { ApprovalItem, ApprovalRequest } from '@sirus/contracts'
import { normalize, numberWord, ordinal, words } from './text.js'

/** The items a deterministic reading chose, or why it could not. */
export type Reading =
  | { readonly kind: 'all' }
  | { readonly kind: 'none' }
  | { readonly kind: 'some'; readonly approved: readonly string[] }
  | { readonly kind: 'unclear' }

const YES = new Set([
  'yes',
  'y',
  'yep',
  'yeah',
  'yup',
  'ok',
  'okay',
  'sure',
  'allow',
  'approve',
  'approved',
  'accept',
  'proceed',
  'go ahead',
  'do it',
  'go for it',
  'all',
  'all of them',
  'everything',
  'yes all',
  'yes to all',
  'allow all',
  'approve all',
  'sounds good',
  'fine',
  'please do',
  'go',
])
const NO = new Set([
  'no',
  'n',
  'nope',
  'nah',
  'deny',
  'denied',
  'cancel',
  'stop',
  'none',
  'nothing',
  'none of them',
  'no way',
  'reject',
  "don't",
  'dont',
  'do not',
  "don't allow",
  'no to all',
  'deny all',
  'never',
  'no none',
  'abort',
  'refuse',
  'decline',
])
const FILLER = new Set([
  'please',
  'thanks',
  'thank',
  'you',
  'thx',
  'now',
  'for',
  'me',
  'ok',
  'then',
])

function stripFiller(text: string): string {
  const parts = words(text.replace(/[.,!]/g, ' '))
  while (parts.length > 1 && FILLER.has(parts[parts.length - 1] ?? '')) parts.pop()
  return parts.join(' ')
}

/** A plain yes or no, with nothing about particular items. */
export function plainAnswer(text: string): 'all' | 'none' | undefined {
  const cleaned = stripFiller(normalize(text))
  if (YES.has(cleaned)) return 'all'
  if (NO.has(cleaned)) return 'none'
  return undefined
}

interface Selection {
  readonly ids: readonly string[]
  /** The text with everything that named an item removed. */
  readonly rest: string
  /** Something looked like an item reference but matched none (a number out of range). */
  readonly stray: boolean
}

const STOP = new Set([
  'the',
  'a',
  'an',
  'of',
  'file',
  'item',
  'items',
  'and',
  'to',
  'png',
  'pdf',
  'txt',
  'md',
  'jpg',
  'doc',
  'docx',
])
/** The distinctive words of a label: no extension, no numbers, no filler. */
const labelTokens = (label: string): readonly string[] =>
  words(
    normalize(label)
      .replace(/\.[a-z0-9]{1,5}$/, '')
      .replace(/[^a-z0-9]+/g, ' '),
  ).filter((w) => /[a-z]/.test(w) && !STOP.has(w))

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Items whose whole label (or all its distinctive words) appears in the text, longest first. */
function matchLabels(
  text: string,
  items: readonly ApprovalItem[],
): { ids: string[]; rest: string } {
  let rest = ` ${text} `
  const ids: string[] = []
  const byLength = [...items].sort((a, b) => b.label.length - a.label.length)
  for (const item of byLength) {
    const label = normalize(item.label)
    if (label === '') continue
    const exact = new RegExp(`(?<=\\s)${escapeRegex(label)}(?=[\\s,.;!?]|$)`)
    if (exact.test(rest)) {
      ids.push(item.id)
      rest = rest.replace(exact, ' ')
    }
  }
  const spoken = new Set(words(rest.replace(/[^a-z0-9]+/g, ' ')))
  for (const item of byLength) {
    const tokens = labelTokens(item.label)
    const allSpoken = tokens.length > 0 && tokens.every((t) => spoken.has(t))
    if (allSpoken && !ids.includes(item.id) && isDistinctive(item, items, tokens)) {
      ids.push(item.id)
      for (const t of tokens) rest = rest.replace(new RegExp(`\\b${t}\\b`), ' ')
    }
  }
  return { ids, rest }
}

/** A label's words only count if no other item's label also contains all of them. */
function isDistinctive(
  item: ApprovalItem,
  items: readonly ApprovalItem[],
  tokens: readonly string[],
): boolean {
  return !items.some(
    (other) => other.id !== item.id && tokens.every((t) => labelTokens(other.label).includes(t)),
  )
}

function expandRange(start: number, end: number): readonly number[] {
  const [lo, hi] = start <= end ? [start, end] : [end, start]
  return Array.from({ length: Math.min(hi - lo + 1, 50) }, (_, i) => lo + i)
}

function numbersIn(
  text: string,
  count: number,
): { numbers: number[]; rest: string; stray: boolean } {
  const numbers: number[] = []
  let rest = text
  rest = rest.replace(/\b(\d+)\s*(?:-|to|through)\s*(\d+)\b/g, (_m, a: string, b: string) => {
    numbers.push(...expandRange(Number(a), Number(b)))
    return ' '
  })
  rest = rest.replace(/\bfirst\s+(\w+)\b/g, (whole, n: string) => {
    const k = numberWord(n) ?? (/^\d+$/.test(n) ? Number(n) : undefined)
    if (k === undefined) return whole
    numbers.push(...expandRange(1, k))
    return ' '
  })
  rest = rest.replace(/\blast\s+(\w+)\b/g, (whole, n: string) => {
    const k = numberWord(n) ?? (/^\d+$/.test(n) ? Number(n) : undefined)
    if (k === undefined) return whole
    numbers.push(...expandRange(count - k + 1, count))
    return ' '
  })
  rest = rest.replace(/\blast\b/g, () => (numbers.push(count), ' '))
  rest = rest.replace(
    /#?\b(\d+)(?:st|nd|rd|th)?\b/g,
    (_m, n: string) => (numbers.push(Number(n)), ' '),
  )
  rest = rest.replace(
    /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/g,
    (_m, o: string) => {
      numbers.push(ordinal(o) ?? 0)
      return ' '
    },
  )
  return { numbers, rest, stray: numbers.some((n) => n < 1 || n > count) }
}

function selectItems(text: string, request: ApprovalRequest): Selection {
  const labels = matchLabels(text, request.items)
  const nums = numbersIn(labels.rest, request.items.length)
  const byNumber = nums.numbers.flatMap((n) => {
    const id = request.items[n - 1]?.id
    return id === undefined ? [] : [id]
  })
  const ids = request.items
    .map((i) => i.id)
    .filter((id) => labels.ids.includes(id) || byNumber.includes(id))
  return { ids, rest: nums.rest, stray: nums.stray }
}

/** A question is not an answer. */
const QUESTION = /\?|^\s*(what|why|how|which|who|when|where|explain|tell me|show me)\b/i
const EXCEPT =
  /\b(but|except|excluding|exclude|besides|apart|other than|without|not|skip|leave|keep|deny|reject|refuse|decline|don't|dont|never)\b/
const ONLY = /\b(only|just|these|those|solely)\b/
const ALL = /\b(all|everything|every|the rest|others)\b/
const LEADING_NO = /^(no|nope|nah|n)\b/
const LEADING_YES = /^(yes|yep|yeah|yup|ok|okay|sure|allow|approve|accept|go ahead|do)\b/

function approvedFrom(request: ApprovalRequest, ids: readonly string[], invert: boolean): Reading {
  const all = request.items.map((i) => i.id)
  const approved = invert
    ? all.filter((id) => !ids.includes(id))
    : all.filter((id) => ids.includes(id))
  if (approved.length === 0) return { kind: 'none' }
  return approved.length === all.length ? { kind: 'all' } : { kind: 'some', approved }
}

/** A deterministic reading of a free-text reply. `unclear` sends it to the model or back to the user. */
export function readVerdict(rawText: string, request: ApprovalRequest): Reading {
  const text = normalize(rawText)
  if (text === '' || QUESTION.test(rawText)) return { kind: 'unclear' }
  const plain = plainAnswer(text)
  if (plain) return { kind: plain }
  const selection = selectItems(text, request)
  if (selection.stray || selection.ids.length === 0) return { kind: 'unclear' }
  const rest = selection.rest
  const leadingNo = LEADING_NO.test(text)
  const exceptWords = EXCEPT.test(leadingNo ? rest.replace(LEADING_NO, '') : rest)
  const only = ONLY.test(rest)
  if (only && !EXCEPT.test(rest.replace(/\b(not only|no)\b/g, '')))
    return approvedFrom(request, selection.ids, false)
  if (exceptWords && (ALL.test(rest) || LEADING_YES.test(text) || !leadingNo)) {
    return approvedFrom(request, selection.ids, true)
  }
  if (leadingNo) return { kind: 'unclear' }
  return approvedFrom(request, selection.ids, false)
}
