import { SirusError } from '@sirus/contracts'
import { z } from 'zod'

/** An app (or window) as the helper reports it. */
export interface AppRef {
  readonly bundleId: string
  readonly name: string
  /** The focused window's title, when known. Used to spot private browser windows. */
  readonly windowTitle?: string | undefined
  /** The process id, when the helper reported it. Reads are bound to it. */
  readonly pid?: number | undefined
}

const PatternSchema = z.string().refine(
  (source) => {
    try {
      new RegExp(source, 'i')
      return true
    } catch {
      return false
    }
  },
  { error: 'not a valid regular expression' },
)

/**
 * Apps SIRUS must never touch. Plain data so users can extend it and the file can be validated.
 * Matching is case-insensitive.
 */
export const DenyListSchema = z.strictObject({
  /** Exact bundle ids. */
  bundleIds: z.array(z.string()),
  /** Regular expressions tested against the bundle id. */
  bundlePatterns: z.array(PatternSchema),
  /** Exact app names. */
  appNames: z.array(z.string()),
  /** Substrings of a window title that mark a private window. */
  titleMarkers: z.array(z.string()),
})

export type DenyList = Readonly<{
  [K in keyof z.infer<typeof DenyListSchema>]: readonly string[]
}>

export const DEFAULT_DENY_LIST: DenyList = Object.freeze({
  bundleIds: Object.freeze(['com.apple.keychainaccess', 'com.apple.Passwords', 'com.apple.wallet']),
  bundlePatterns: Object.freeze([
    // Password managers.
    '^com\\.1password\\.',
    '^com\\.agilebits\\.',
    '^com\\.bitwarden\\.',
    '^com\\.lastpass\\.',
    '^com\\.dashlane\\.',
    '^org\\.keepassxc\\.',
    '^me\\.proton\\.pass',
    '^com\\.nordsec\\.nordpass',
    '^io\\.enpass\\.',
    // Crypto wallets.
    '^com\\.ledger\\.',
    '^io\\.trezor\\.',
    '^org\\.electrum\\.',
    '^exodus\\.',
    '^io\\.metamask\\.',
    '^com\\.coinbase\\.',
    // Banking and payments, by common name or by a "bank" label in the id.
    '(^|\\.)(chase|bankofamerica|wellsfargo|citibank|capitalone|usbank|schwab|fidelity|paypal|venmo|revolut|monzo|wise|zelle)(\\.|$)',
    '(^|\\.)(bank|banking|wallet)(\\.|$)',
  ]),
  appNames: Object.freeze([
    '1Password',
    'Bitwarden',
    'Keychain Access',
    'Passwords',
    'Wallet',
    'Ledger Live',
    'Trezor Suite',
  ]),
  titleMarkers: Object.freeze(['Private Browsing', 'Private Window', 'Incognito', 'InPrivate']),
})

function checkPatterns(patterns: readonly string[]): void {
  for (const source of patterns) {
    try {
      new RegExp(source, 'i')
    } catch {
      throw new SirusError('validation', `Not a valid deny-list pattern: ${source}`)
    }
  }
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)]
}

/** Merge a user's additions into a list. Neither input changes; the default can only grow. */
export function extendDenyList(base: DenyList, extra: Partial<DenyList>): DenyList {
  checkPatterns(extra.bundlePatterns ?? [])
  return {
    bundleIds: unique([...base.bundleIds, ...(extra.bundleIds ?? [])]),
    bundlePatterns: unique([...base.bundlePatterns, ...(extra.bundlePatterns ?? [])]),
    appNames: unique([...base.appNames, ...(extra.appNames ?? [])]),
    titleMarkers: unique([...base.titleMarkers, ...(extra.titleMarkers ?? [])]),
  }
}

export interface DenyMatch {
  readonly rule: 'bundleId' | 'bundlePattern' | 'appName' | 'titleMarker'
  readonly reason: string
}

function matchesPattern(source: string, value: string): boolean {
  try {
    return new RegExp(source, 'i').test(value)
  } catch {
    // A rule that cannot be read must not switch protection off: treat it as a match.
    return true
  }
}

/** An app name as people write it: no folders, no `.app`, no case, no invisible characters. */
export function normalizeAppName(name: string): string {
  const base =
    name
      .normalize('NFKC')
      .replace(/\p{Cf}/gu, '')
      .trim()
      .split(/[\\/]/)
      .pop() ?? ''
  return base
    .replace(/\.app$/i, '')
    .trim()
    .toLowerCase()
}

const BROWSER_BUNDLES =
  /^(com\.apple\.safari(technologypreview)?|com\.google\.chrome(\..+)?|org\.mozilla\.(firefox|nightly|firefoxdeveloperedition)|com\.microsoft\.edgemac(\..+)?|com\.brave\.browser(\..+)?|company\.thebrowser\..+|com\.operasoftware\..+|com\.vivaldi\..+|org\.chromium\..+|org\.torproject\..+|app\.zen-browser\..+|com\.duckduckgo\..+|com\.kagi\..+|com\.sigmaos\..+)$/i

/** Browsers can show private windows, so their window title must be known to be allowed. */
export function isBrowserBundle(bundleId: string): boolean {
  return BROWSER_BUNDLES.test(bundleId)
}

/** Why this app or window is off limits, or undefined when it is not on the list. */
export function matchDenyList(app: AppRef, list: DenyList): DenyMatch | undefined {
  const bundle = app.bundleId.toLowerCase()
  if (list.bundleIds.some((id) => id.toLowerCase() === bundle)) {
    return { rule: 'bundleId', reason: `${app.name} is on the never-use list` }
  }
  if (list.bundlePatterns.some((source) => matchesPattern(source, app.bundleId))) {
    return {
      rule: 'bundlePattern',
      reason: `${app.name} looks like a password, wallet or banking app`,
    }
  }
  const name = normalizeAppName(app.name)
  if (list.appNames.some((entry) => normalizeAppName(entry) === name)) {
    return { rule: 'appName', reason: `${app.name} is on the never-use list` }
  }
  const title = app.windowTitle?.toLowerCase()
  if (title !== undefined && list.titleMarkers.some((m) => title.includes(m.toLowerCase()))) {
    return { rule: 'titleMarker', reason: 'this looks like a private browsing window' }
  }
  return undefined
}

/**
 * `matchDenyList` plus a fail-closed rule: a browser whose window title is unknown might be a
 * private window, so it is refused.
 */
export function denyReason(app: AppRef, list: DenyList): DenyMatch | undefined {
  const matched = matchDenyList(app, list)
  if (matched !== undefined) return matched
  if (isBrowserBundle(app.bundleId) && app.windowTitle === undefined) {
    return {
      rule: 'titleMarker',
      reason: `${app.name} is a browser and SIRUS cannot tell whether this window is private`,
    }
  }
  return undefined
}
