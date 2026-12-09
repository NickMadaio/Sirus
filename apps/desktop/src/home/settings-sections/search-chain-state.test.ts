import type { Settings } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import {
  browserReady,
  browserSearchState,
  keylessState,
  localToolsState,
  ownKeyState,
  searxngState,
  type ChainFacts,
} from './search-chain-state.js'

const base: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}

const facts = (extra: Partial<ChainFacts> = {}): ChainFacts => ({
  draft: base,
  keys: {},
  browser: null,
  tools: null,
  ...extra,
})

describe('the state of each search source', () => {
  it('own key is on once any key is saved', () => {
    expect(ownKeyState(facts())).toBe('off')
    expect(ownKeyState(facts({ keys: { brave: false, exa: true } }))).toBe('on')
  })

  it('keyless Tavily is on unless switched off', () => {
    expect(keylessState(facts())).toBe('on')
    expect(
      keylessState(facts({ draft: { ...base, search: { ddgs: true, cloudKeyless: false } } })),
    ).toBe('off')
  })

  it('local tools need setup until installed', () => {
    expect(localToolsState(facts())).toBe('setup')
    expect(localToolsState(facts({ tools: { status: 'ready', enabled: true } }))).toBe('on')
    expect(localToolsState(facts({ draft: { ...base, search: { ddgs: false } } }))).toBe('off')
  })

  it('browser search needs the browser ready and saved on', () => {
    expect(browserReady({ status: 'ready', enabled: true })).toBe(true)
    expect(browserReady({ status: 'ready', enabled: false })).toBe(false)
    expect(browserReady(null)).toBe(false)
    expect(browserSearchState(facts())).toBe('setup')
    expect(browserSearchState(facts({ browser: { status: 'ready', enabled: true } }))).toBe('on')
    const off = { ...base, search: { ddgs: true, browserFallback: false } }
    expect(browserSearchState(facts({ draft: off }))).toBe('off')
  })

  it('SearXNG is on with an address', () => {
    expect(searxngState(base)).toBe('off')
    expect(searxngState({ ...base, search: { ddgs: true, searxngUrl: ' http://s:8080 ' } })).toBe(
      'on',
    )
  })
})
