import type { Settings } from '@sirus/app-api'
import type { DownloadInfo } from './download-format.js'
import type { KeyFlags } from './use-search-keys.js'

export type SourceState = 'on' | 'off' | 'setup'

export const STATE_LABELS: Readonly<Record<SourceState, string>> = {
  on: 'On',
  off: 'Off',
  setup: 'Needs setup',
}

export interface ChainFacts {
  readonly draft: Settings
  readonly keys: KeyFlags
  readonly browser: DownloadInfo | null
  readonly tools: DownloadInfo | null
}

/** Any of Brave, Tavily or Exa has a saved key. */
export function hasAnyKey(keys: KeyFlags): boolean {
  return Object.values(keys).some((set) => set)
}

export function ownKeyState(facts: ChainFacts): SourceState {
  return hasAnyKey(facts.keys) ? 'on' : 'off'
}

export function keylessState(facts: ChainFacts): SourceState {
  return facts.draft.search.cloudKeyless === false ? 'off' : 'on'
}

/** The local tools: on once switched on and installed; "needs setup" while switched on but not there. */
export function localToolsState(facts: ChainFacts): SourceState {
  if (!facts.draft.search.ddgs) return 'off'
  return facts.tools?.status === 'ready' ? 'on' : 'setup'
}

/** True when the browser is saved on and installed, which the last-resort search needs. */
export function browserReady(browser: DownloadInfo | null): boolean {
  return browser?.status === 'ready' && browser.enabled
}

export function browserSearchState(facts: ChainFacts): SourceState {
  if (facts.draft.search.browserFallback === false) return 'off'
  return browserReady(facts.browser) ? 'on' : 'setup'
}

export function searxngState(draft: Settings): SourceState {
  return (draft.search.searxngUrl ?? '').trim() === '' ? 'off' : 'on'
}
