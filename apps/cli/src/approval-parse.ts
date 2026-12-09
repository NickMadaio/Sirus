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
  'nah',
  'never',
  'dont',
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
/** With item numbers, these name what to leave out: "all but 2", "not 3". */
const EXCLUDING = new Set(['except', 'but', 'not', 'without', 'exclude', 'skip', 'no', 'besides'])
/** Refusals that say nothing about the other items: "reject 2" is not "approve 1 and 3". */
const REFUSING = new Set([
  'dont',
  'wont',
  'cant',
  'cannot',
  'never',
  'reject',
  'deny',
  'cancel',
  'stop',
  'nope',
  'nah',
  'refuse',
  'decline',
])
/** Verbs that turn a following "not"/"no" into a refusal: "do not approve 1". */
const APPROVING_VERBS = new Set(['approve', 'allow', 'accept', 'run', 'do', 'go', 'proceed'])
/** Words that may sit around item numbers without changing the meaning. */
const NEUTRAL = new Set([
  'and',
  'also',
  'plus',
  'item',
  'items',
  'number',
  'numbers',
  'num',
  'rest',
  'others',
  'other',
  'of',
  'to',
  'a',
  'an',
  'for',
  'those',
])
const ONLY = new Set(['only', 'just'])
const SOFT_NO = new Set(['no', 'nope', 'nah'])
const HINT = 'Answer y, n, or name items, e.g. "only 1 and 3".'

const words = (text: string): readonly string[] =>
  text
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .match(/[a-z]+|\d+/g) ?? []

/** "not approve" / "no run" is a refusal, not an exclusion. */
function foldRefusals(tokens: readonly string[]): readonly string[] {
  return tokens.map((token, i) => {
    const next = tokens[i + 1]
    const negates = token === 'not' || token === 'no'
    return negates && next !== undefined && APPROVING_VERBS.has(next) ? 'dont' : token
  })
}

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
  const approved = approvedWithNumbers(foldRefusals(tokens), everyId, named)
  if (approved === undefined) {
    return { kind: 'unclear', hint: `I can't tell if that approves or refuses items. ${HINT}` }
  }
  return { kind: 'verdict', verdict: verdictFor(request, approved, raw) }
}

/**
 * Which items an answer with item numbers approves, or `undefined` when it is
 * not clear. Naming items approves them only with a positive cue or a bare
 * list; a negation turns the named items into exclusions only when that is
 * the plain reading; a refusal ("reject 2") says nothing about the rest.
 */
function approvedWithNumbers(
  tokens: readonly string[],
  everyId: ReadonlySet<string>,
  named: ReadonlySet<string>,
): ReadonlySet<string> | undefined {
  const known = (token: string): boolean =>
    /^\d+$/.test(token) ||
    token in NUMBER_WORDS ||
    YES.has(token) ||
    FILLER.has(token) ||
    QUANTIFIERS.has(token) ||
    NEUTRAL.has(token) ||
    ONLY.has(token) ||
    EXCLUDING.has(token) ||
    REFUSING.has(token)
  if (!tokens.every(known)) return undefined
  const firstOnly = tokens.findIndex((token) => ONLY.has(token))
  const negations = tokens.flatMap((token, i) =>
    EXCLUDING.has(token) || REFUSING.has(token) ? [{ token, i }] : [],
  )
  if (negations.length === 0) return named
  if (firstOnly >= 0) {
    // "no, only 2": the refusal is of everything else.
    const leading = negations.every(({ token, i }) => SOFT_NO.has(token) && i < firstOnly)
    return leading ? named : undefined
  }
  if (tokens.some((token) => REFUSING.has(token))) return undefined
  return new Set([...everyId].filter((id) => !named.has(id)))
}

export const DENY_ALL_NOTE = 'No usable answer was given, so nothing was approved.'

/** A fail-closed verdict: nothing approved. */
export function denyAll(request: ApprovalRequest, note: string = DENY_ALL_NOTE): ApprovalVerdict {
  return { ...verdictFor(request, new Set(), ''), note }
}
