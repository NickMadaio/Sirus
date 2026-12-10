import { ApprovalRequestSchema, type ApprovalVerdict } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import {
  accessRequestId,
  buildAccessRequest,
  decideAppAccess,
  grantFromVerdict,
  scopeCovers,
  type Grant,
} from './app-permissions.js'
import { DEFAULT_DENY_LIST, type AppRef } from './deny-list.js'
import { createAppBroker, createGrantStore, type GrantPersistence } from './grant-store.js'

const mail: AppRef = { bundleId: 'com.apple.mail', name: 'Mail' }
const vault: AppRef = { bundleId: 'com.1password.1password', name: '1Password' }
const grant = (scope: Grant['scope'], duration: Grant['duration'] = 'always'): Grant => ({
  bundleId: mail.bundleId,
  name: 'Mail',
  duration,
  scope,
})

describe('decideAppAccess', () => {
  it('asks the first time, with a valid approval card', () => {
    const decision = decideAppAccess(mail, 'read', [], DEFAULT_DENY_LIST)
    if (decision.action !== 'ask') throw new Error('expected ask')
    expect(ApprovalRequestSchema.safeParse(decision.request).success).toBe(true)
    expect(decision.request.title).toBe("Allow SIRUS to use 'Mail'?")
    expect(decision.request.options).toEqual(['once', 'always'])
    expect(decision.request.items.map((i) => i.id)).toEqual(['read', 'act'])
  })

  it('words the card for the intent', () => {
    expect(buildAccessRequest(mail, 'act').summary).toContain('click')
    expect(buildAccessRequest(mail, 'read').summary).toContain('look at')
  })

  it('allows when a grant covers the intent', () => {
    expect(decideAppAccess(mail, 'read', [grant('read')], DEFAULT_DENY_LIST).action).toBe('allow')
    expect(decideAppAccess(mail, 'read', [grant('act')], DEFAULT_DENY_LIST).action).toBe('allow')
    expect(decideAppAccess(mail, 'act', [grant('act')], DEFAULT_DENY_LIST).action).toBe('allow')
  })

  it('asks again when a read grant meets an act intent', () => {
    expect(decideAppAccess(mail, 'act', [grant('read')], DEFAULT_DENY_LIST).action).toBe('ask')
  })

  it('ignores grants for other apps', () => {
    const other = { ...grant('act'), bundleId: 'com.apple.finder' }
    expect(decideAppAccess(mail, 'read', [other], DEFAULT_DENY_LIST).action).toBe('ask')
  })

  it('prefers a lasting grant over a one-time one', () => {
    const decision = decideAppAccess(
      mail,
      'read',
      [grant('act', 'once'), grant('read', 'always')],
      DEFAULT_DENY_LIST,
    )
    expect(decision).toMatchObject({ action: 'allow', grant: { duration: 'always' } })
  })

  it('denies a denied app even with a grant, and a private window', () => {
    const forged: Grant = { ...grant('act'), bundleId: vault.bundleId, name: '1Password' }
    expect(decideAppAccess(vault, 'read', [forged], DEFAULT_DENY_LIST).action).toBe('deny')
    const priv = { bundleId: 'com.apple.Safari', name: 'Safari', windowTitle: 'Private Browsing' }
    expect(decideAppAccess(priv, 'read', [], DEFAULT_DENY_LIST)).toMatchObject({ action: 'deny' })
  })

  it('scopeCovers is act-includes-read', () => {
    expect(scopeCovers('act', 'read')).toBe(true)
    expect(scopeCovers('read', 'act')).toBe(false)
  })

  it('makes a safe request id for odd bundle ids', () => {
    expect(accessRequestId({ bundleId: 'a b/c', name: 'x' })).toBe('app-access:a_b_c')
  })
})

describe('grantFromVerdict', () => {
  const request = buildAccessRequest(mail, 'act')
  const verdict = (
    items: [string, boolean][],
    scope?: 'once' | 'always',
    decision: ApprovalVerdict['decision'] = 'partial',
  ): ApprovalVerdict => ({
    requestId: request.id,
    decision,
    itemVerdicts: items.map(([itemId, approved]) => ({ itemId, approved })),
    ...(scope === undefined ? {} : { scope }),
    source: 'user',
  })

  it('maps item and scope choices', () => {
    expect(grantFromVerdict(mail, request, verdict([['act', true]], 'always'))).toEqual(
      grant('act'),
    )
    expect(grantFromVerdict(mail, request, verdict([['read', true]]))).toEqual(
      grant('read', 'once'),
    )
    expect(
      grantFromVerdict(
        mail,
        request,
        verdict(
          [
            ['read', true],
            ['act', true],
          ],
          'once',
          'approve_all',
        ),
      ),
    ).toEqual(grant('act', 'once'))
  })

  it('returns undefined when the user refuses', () => {
    const refused = verdict(
      [
        ['read', false],
        ['act', false],
      ],
      undefined,
      'deny_all',
    )
    expect(grantFromVerdict(mail, request, refused)).toBeUndefined()
  })
})

function memoryPersistence(initial?: unknown): GrantPersistence & { saved: unknown[] } {
  const saved: unknown[] = []
  return {
    saved,
    read: () => Promise.resolve(initial),
    write: (data) => {
      saved.push(data)
      return Promise.resolve()
    },
  }
}

describe('grant store', () => {
  it('persists only lasting grants and upgrades in place', async () => {
    const persistence = memoryPersistence()
    const store = await createGrantStore({ persistence, denyList: DEFAULT_DENY_LIST })
    await store.grant(mail, 'always', 'read')
    await store.grant(mail, 'always', 'act')
    await store.grant({ bundleId: 'com.apple.finder', name: 'Finder' }, 'once', 'read')
    expect(store.grants()).toHaveLength(2)
    expect(persistence.saved.at(-1)).toEqual({ version: 1, grants: [grant('act')] })
  })

  it('loads saved grants, and keeps a one-time grant to the chat it was given in', async () => {
    const persistence = memoryPersistence({ version: 1, grants: [grant('read')] })
    const store = await createGrantStore({ persistence, denyList: DEFAULT_DENY_LIST })
    expect(store.loadWarning).toBeUndefined()
    const finder = { bundleId: 'com.apple.finder', name: 'Finder' }
    await store.grant(finder, 'once', 'act', 'chat_a')
    expect(store.grants('chat_a')).toHaveLength(2)
    expect(store.grants('chat_b')).toEqual([grant('read')])
    expect(store.grants()).toEqual([grant('read')])
    await store.revoke('com.apple.finder')
    expect(store.grants('chat_a')).toEqual([grant('read')])
  })

  it('refuses to grant a denied app, even if asked directly', async () => {
    const store = await createGrantStore({
      persistence: memoryPersistence(),
      denyList: DEFAULT_DENY_LIST,
    })
    await expect(store.grant(vault, 'always', 'act')).rejects.toMatchObject({
      code: 'policy_denied',
    })
    expect(store.grants()).toEqual([])
  })

  it('starts empty with a warning when the saved data is bad or unreadable', async () => {
    const bad = await createGrantStore({
      persistence: memoryPersistence({ version: 2 }),
      denyList: DEFAULT_DENY_LIST,
    })
    expect(bad.loadWarning).toMatch(/unreadable/)
    const throwing = await createGrantStore({
      persistence: {
        read: () => Promise.reject(new Error('disk')),
        write: () => Promise.resolve(),
      },
      denyList: DEFAULT_DENY_LIST,
    })
    expect(throwing.loadWarning).toMatch(/disk/)
    const nothing = await createGrantStore({
      persistence: memoryPersistence(null),
      denyList: DEFAULT_DENY_LIST,
    })
    expect(nothing.grants()).toEqual([])
  })

  it('revokes both kinds for an app', async () => {
    const persistence = memoryPersistence()
    const store = await createGrantStore({ persistence, denyList: DEFAULT_DENY_LIST })
    await store.grant(mail, 'always', 'act')
    await store.grant(mail, 'once', 'read')
    await store.revoke(mail.bundleId)
    expect(store.grants()).toEqual([])
    expect(persistence.saved.at(-1)).toEqual({ version: 1, grants: [] })
  })

  it('the broker decides from the live store', async () => {
    const store = await createGrantStore({
      persistence: memoryPersistence(),
      denyList: DEFAULT_DENY_LIST,
    })
    const broker = createAppBroker(store, DEFAULT_DENY_LIST)
    expect(broker.decide(mail, 'read').action).toBe('ask')
    await store.grant(mail, 'always', 'read')
    expect(broker.decide(mail, 'read').action).toBe('allow')
    expect(broker.decide(vault, 'read').action).toBe('deny')
  })
})
