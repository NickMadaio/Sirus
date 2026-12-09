import type { ApprovalRequest, ApprovalVerdict } from '@sirus/contracts'

/** What a typed answer to an approval card means. */
export type ParsedApproval =
  | { readonly kind: 'verdict'; readonly verdict: ApprovalVerdict }
  | { readonly kind: 'unclear'; readonly hint: string }

const YES = new Set([
  'y',
  'yes',
  'yep',
  'yeah',
  'ok',
  'okay',
  'sure',
  'approve',
  'allow',
  'go',
  'proceed',
  'accept',
])
const NO = new Set([
  'n',
  'no',
  'nope',
  'none',
  'deny',
  'cancel',
  'stop',
  'reject',
  'refuse',
  'nothing',
  'skip',
])
/** Words that change nothing: "yes, go ahead", "no thanks". */
const FILLER = new Set(['ahead', 'do', 'it', 'thanks', 'thank', 'you', 'please', 'them', 'the'])
/** "all" and "everything" alone mean yes; next to "deny" or "no" they only stress it. */
const QUANTIFIERS = new Set(['all', 'everything'])
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  three: 3,
  third: 3,
  four: 4,
  fourth: 4,
  five: 5,
  fifth: 5,
  six: 6,
  sixth: 6,
  seven: 7,
  seventh: 7,
  eight: 8,
  eighth: 8,
  nine: 9,
  ninth: 9,
  ten: 10,
  tenth: 10,
}
const EXCLUDING = new Set(['except', 'but', 'not', 'without', 'exclude', 'skip', 'deny', 'no'])
const HINT = 'Answer y, n, or name items, e.g. "only 1 and 3".'

const words = (text: string): readonly string[] => text.toLowerCase().match(/[a-z]+|\d+/g) ?? []

function mentionedNumbers(tokens: readonly string[]): readonly number[] {
  return tokens.flatMap((token) => {
    const value = /^\d+$/.test(token) ? Number(token) : NUMBER_WORDS[token]
    return value === undefined ? [] : [value]
  })
}

function verdictFor(
  request: ApprovalRequest,
  approved: ReadonlySet<string>,
  raw: string,
): ApprovalVerdict {
  const itemVerdicts = request.items.map((item) => ({
    itemId: item.id,
    approved: approved.has(item.id),
  }))
  const count = itemVerdicts.filter((item) => item.approved).length
  const decision =
    count === request.items.length ? 'approve_all' : count === 0 ? 'deny_all' : 'partial'
  return {
    requestId: request.id,
    decision,
    itemVerdicts,
    scope: 'once',
    source: 'user',
    ...(decision === 'partial' ? { note: raw.trim() } : {}),
  }
}

/**
 * A deterministic reading of a typed answer: yes, no, or a list of item
 * numbers ("only 1 and 3", "all but 2"). Anything else is `unclear`, so the
 * caller asks again; nothing is ever approved by guesswork. (M2 adds a
 * model-based reading for free-form partial answers.)
 */
export function parseApproval(request: ApprovalRequest, raw: string): ParsedApproval {
  const tokens = words(raw)
  const everyId = new Set(request.items.map((item) => item.id))
  const none = new Set<string>()
  const numbers = mentionedNumbers(tokens)
  if (tokens.includes('these') || tokens.includes('those')) {
    return { kind: 'unclear', hint: `I can't tell which items "these" are. ${HINT}` }
  }
  if (numbers.length === 0) {
    const core = tokens.filter((token) => !FILLER.has(token) && !QUANTIFIERS.has(token))
    const stressed = tokens.some((token) => QUANTIFIERS.has(token))
    if (core.length > 0 && core.every((token) => NO.has(token))) {
      return { kind: 'verdict', verdict: verdictFor(request, none, raw) }
    }
    const saysYes = core.length > 0 ? core.every((token) => YES.has(token)) : stressed
    if (saysYes) return { kind: 'verdict', verdict: verdictFor(request, everyId, raw) }
    return { kind: 'unclear', hint: HINT }
  }
  if (numbers.some((n) => n < 1 || n > request.items.length)) {
    return { kind: 'unclear', hint: `Item numbers run from 1 to ${String(request.items.length)}.` }
  }
  const named = new Set(numbers.flatMap((n) => request.items[n - 1]?.id ?? []))
  const excluding = !tokens.includes('only') && tokens.some((token) => EXCLUDING.has(token))
  const approved = excluding ? new Set([...everyId].filter((id) => !named.has(id))) : named
  return { kind: 'verdict', verdict: verdictFor(request, approved, raw) }
}

export const DENY_ALL_NOTE = 'No usable answer was given, so nothing was approved.'

/** A fail-closed verdict: nothing approved. */
export function denyAll(request: ApprovalRequest, note: string = DENY_ALL_NOTE): ApprovalVerdict {
  return { ...verdictFor(request, new Set(), ''), note }
}
