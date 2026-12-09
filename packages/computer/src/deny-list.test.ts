import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DENY_LIST,
  DenyListSchema,
  extendDenyList,
  matchDenyList,
  type AppRef,
} from './deny-list.js'

const app = (bundleId: string, name: string, windowTitle?: string): AppRef => ({
  bundleId,
  name,
  windowTitle,
})

describe('default deny list', () => {
  it.each([
    ['com.1password.1password', '1Password'],
    ['com.agilebits.onepassword7', '1Password 7'],
    ['com.bitwarden.desktop', 'Bitwarden'],
    ['com.apple.keychainaccess', 'Keychain Access'],
    ['com.apple.Passwords', 'Passwords'],
    ['com.chase.mobile', 'Chase'],
    ['com.example.bank.app', 'My Bank'],
    ['io.metamask.desktop', 'MetaMask'],
  ])('denies %s', (bundleId, name) => {
    expect(matchDenyList(app(bundleId, name), DEFAULT_DENY_LIST)).toBeDefined()
  })

  it('denies by app name when the bundle id is unknown', () => {
    const match = matchDenyList(app('x.y.z', 'ledger live'), DEFAULT_DENY_LIST)
    expect(match?.rule).toBe('appName')
  })

  it.each(['Private Browsing - Safari', 'New Incognito Tab', 'Mozilla - InPrivate'])(
    'denies a private window titled %s',
    (title) => {
      const match = matchDenyList(app('com.apple.Safari', 'Safari', title), DEFAULT_DENY_LIST)
      expect(match?.rule).toBe('titleMarker')
    },
  )

  it.each([
    ['com.apple.mail', 'Mail', 'Inbox'],
    ['com.apple.finder', 'Finder', undefined],
    ['com.microsoft.VSCode', 'Code', 'index.ts'],
    ['com.apple.Safari', 'Safari', 'PyTorch tutorial'],
  ])('allows %s', (bundleId, name, title) => {
    expect(matchDenyList(app(bundleId, name, title), DEFAULT_DENY_LIST)).toBeUndefined()
  })
})

describe('extending the list', () => {
  it('adds user entries without changing the base and dedupes', () => {
    const extended = extendDenyList(DEFAULT_DENY_LIST, {
      bundleIds: ['com.example.secret', 'com.apple.Passwords'],
      titleMarkers: ['Confidential'],
    })
    expect(matchDenyList(app('com.example.secret', 'Secret'), extended)).toBeDefined()
    expect(matchDenyList(app('a', 'b', 'Confidential memo'), extended)).toBeDefined()
    expect(matchDenyList(app('com.example.secret', 'Secret'), DEFAULT_DENY_LIST)).toBeUndefined()
    expect(extended.bundleIds.filter((id) => id === 'com.apple.Passwords')).toHaveLength(1)
    expect(extendDenyList(DEFAULT_DENY_LIST, {}).appNames).toEqual(DEFAULT_DENY_LIST.appNames)
  })

  it('validates a persisted list and rejects bad regular expressions', () => {
    expect(DenyListSchema.safeParse(DEFAULT_DENY_LIST).success).toBe(true)
    const bad = { ...DEFAULT_DENY_LIST, bundlePatterns: ['('] }
    expect(DenyListSchema.safeParse(bad).success).toBe(false)
  })

  it('treats a broken pattern as a match (fails closed) instead of switching protection off', () => {
    const list = { ...DEFAULT_DENY_LIST, bundlePatterns: ['('] }
    expect(matchDenyList(app('a.b', 'Thing'), list)?.rule).toBe('bundlePattern')
  })
})
