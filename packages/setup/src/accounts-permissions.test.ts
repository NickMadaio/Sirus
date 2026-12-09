import { describe, expect, it } from 'vitest'
import type { HelperClient } from '@sirus/computer'
import { accountsFor, withSocialX } from './accounts-step.js'
import { checkPermissions, describePermissions } from './permissions-step.js'
import { baseSettings, testDeps } from './testing/fakes.js'

describe('accounts', () => {
  it('has everything off by default and the later items as placeholders', () => {
    const accounts = accountsFor(baseSettings)
    expect(accounts.x.enabled).toBe(false)
    expect(accounts.reddit.available).toBe(false)
    expect(accounts.cloud.available).toBe(false)
  })

  it('maps the X switch onto the socialX setting without mutating', () => {
    const on = withSocialX(baseSettings, true)
    expect(on.socialX).toBe(true)
    expect(baseSettings.socialX).toBeUndefined()
    expect(accountsFor(on).x.enabled).toBe(true)
  })
})

const HELPER = '/data/helpers/SIRUS Helper.app/Contents/MacOS/sirus-helper'

function permissionDeps(spawned: string[], computerUse: boolean) {
  const client: HelperClient = {
    call: (() =>
      Promise.resolve({ accessibility: true, screenRecording: false })) as HelperClient['call'],
    closed: false,
    close: () => undefined,
  }
  const deps = testDeps({
    platform: 'darwin',
    dataDir: '/data',
    permissions: {
      moduleDir: '/nowhere/node_modules/x',
      exists: (path) => path === HELPER,
      connect: (path) => {
        spawned.push(path)
        return client
      },
      trust: () => Promise.resolve({ ok: true }),
    },
  })
  return { deps, settings: { ...baseSettings, computerUse } }
}

describe('permissions', () => {
  it('explains the two Mac permissions and lists the blocked apps, read-only', () => {
    const { deps, settings } = permissionDeps([], false)
    const info = describePermissions(deps, settings)
    expect(info.osPrompts).toBe(true)
    expect(info.items.map((i) => i.id)).toEqual(['accessibility', 'screenRecording'])
    expect(info.blockedApps.appNames).toContain('Keychain Access')
    expect(info.canCheck).toBe(false)
    expect(info.computerUse).toEqual({ enabled: false, helperInstalled: true })
  })

  it('does not check, or start a helper, while computer use is off', async () => {
    const spawned: string[] = []
    const { deps, settings } = permissionDeps(spawned, false)
    const result = await checkPermissions(deps, settings)
    expect(result.status).toBe('unavailable')
    expect(spawned).toEqual([])
  })

  it('checks only when computer use is on and the helper is installed', async () => {
    const spawned: string[] = []
    const { deps, settings } = permissionDeps(spawned, true)
    expect(describePermissions(deps, settings).canCheck).toBe(true)
    const result = await checkPermissions(deps, settings)
    expect(result).toMatchObject({ status: 'checked', accessibility: true, screenRecording: false })
    expect(JSON.stringify(result)).toContain('Screen Recording')
    expect(spawned).toEqual([HELPER])
  })

  it('says there are no OS prompts elsewhere, and still shows the blocked list', () => {
    const deps = testDeps({ platform: 'win32' })
    const info = describePermissions(deps, baseSettings)
    expect(info.osPrompts).toBe(false)
    expect(info.items).toEqual([])
    expect(info.blockedApps.titleMarkers.length).toBeGreaterThan(0)
    expect(info.computerUse.helperInstalled).toBe(false)
  })
})
