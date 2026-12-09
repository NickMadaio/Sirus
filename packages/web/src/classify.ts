import type { FetchResult } from './fetch-page.js'
import type { Extracted, PageSignals } from './extract.js'

export const VERDICTS = [
  'ok',
  'empty',
  'js_shell',
  'paywall',
  'challenge',
  'blocked',
  'not_html',
  'pdf',
] as const
export type Verdict = (typeof VERDICTS)[number]

/** Below this much readable text, a page with heavy scripting is a JavaScript shell. */
export const SHELL_TEXT_LIMIT = 200
/** Below this much readable text, a page is empty. */
export const EMPTY_TEXT_LIMIT = 40
/** Paywall markers only count on short pages; a long article that mentions subscribing is fine. */
export const PAYWALL_TEXT_LIMIT = 4000

const CHALLENGE_MARKERS = [
  'just a moment...',
  'checking your browser',
  'verify you are human',
  'verifying you are human',
  'cf-chl',
  'challenge-platform',
  'cf-browser-verification',
  'attention required! | cloudflare',
  'captcha',
  'are you a robot',
  'unusual traffic from your computer',
  'press & hold',
]

const PAYWALL_MARKERS = [
  'subscribe to continue reading',
  'subscribe to read',
  'subscribers only',
  'subscriber-only',
  'for subscribers',
  'sign in to continue reading',
  'create a free account to continue',
  'you have reached your free article limit',
  "you've reached your article limit",
  'become a member to read',
  'paywall',
  'unlock this article',
]

const SHELL_HINTS = [
  'enable javascript',
  'javascript is required',
  'requires javascript',
  'turn on javascript',
]
const BLOCKED_STATUSES = new Set([401, 403, 407, 429, 451])

function hasAny(text: string, markers: readonly string[]): boolean {
  return markers.some((marker) => text.includes(marker))
}

function isChallenge(fetched: FetchResult, signals: PageSignals | undefined): boolean {
  const raw = fetched.body.slice(0, 20_000).toLowerCase()
  if (hasAny(raw, CHALLENGE_MARKERS) && (signals === undefined || signals.sample.length < 3000)) {
    return true
  }
  return false
}

function isJsShell(extracted: Extracted): boolean {
  const { signals, textLength } = extracted
  if (textLength >= SHELL_TEXT_LIMIT) return false
  return signals.scriptCount >= 3 || signals.hasAppRoot || hasAny(signals.noscript, SHELL_HINTS)
}

/**
 * Decide what a fetched page is. Never tries to get past a challenge: that verdict just tells the
 * caller to stop and let the user look.
 */
export function classifyPage(fetched: FetchResult, extracted?: Extracted): Verdict {
  if (fetched.kind === 'pdf') return 'pdf'
  if (fetched.kind === 'other') return 'not_html'
  if (isChallenge(fetched, extracted?.signals)) return 'challenge'
  if (BLOCKED_STATUSES.has(fetched.status)) return 'blocked'
  if (fetched.status >= 400) return 'empty'
  if (fetched.kind === 'text') return fetched.body.trim().length < EMPTY_TEXT_LIMIT ? 'empty' : 'ok'
  if (extracted === undefined) return 'empty'
  if (
    extracted.textLength < PAYWALL_TEXT_LIMIT &&
    hasAny(extracted.signals.sample, PAYWALL_MARKERS)
  ) {
    return 'paywall'
  }
  if (isJsShell(extracted)) return 'js_shell'
  return extracted.textLength < EMPTY_TEXT_LIMIT ? 'empty' : 'ok'
}

const NOTES: Readonly<Record<Verdict, string>> = {
  ok: '',
  empty: 'The page had no readable content.',
  js_shell:
    'The page builds its content with JavaScript, so a plain read found almost nothing. A rendered read would be needed.',
  paywall: 'The page is behind a paywall or sign-in; only a teaser was available.',
  challenge:
    'The site showed a bot check ("verify you are human" or similar). SIRUS does not try to get past it; ask the user to open the page, or use another source.',
  blocked: 'The site refused the request (blocked or rate limited). Try another source.',
  not_html: 'The address is not a web page (binary or unsupported content).',
  pdf: 'The address is a PDF. Download it and open it with read_document.',
}

export function verdictNote(verdict: Verdict, status?: number): string {
  const note = NOTES[verdict]
  return status !== undefined && status >= 400 && verdict !== 'ok'
    ? `${note} (HTTP ${status})`
    : note
}
