import { describe, expect, it } from 'vitest'
import type { HelperClient } from '@sirus/computer'
import {
  checkComputerPermissions,
  isHelperInstalled,
  permissionsUnavailable,
  type PermissionsDeps,
} from './computer-permissions.js'

const HELPER = '/data/helpers/SIRUS Helper.app/Contents/MacOS/sirus-helper'

function deps(overrides: Partial<PermissionsDeps> = {}): PermissionsDeps & {
  readonly calls: string[]
  readonly spawned: string[]
} {
  const calls: string[] = []
  const spawned: string[] = []
  const client: HelperClient = {
    call: ((method: string, params: unknown) => {
      calls.push(`${method}:${JSON.stringify(params)}`)
      return Promise.resolve({ accessibility: true, screenRecording: false })
    }) as HelperClient['call'],
    closed: false,
    close: () => {
      calls.push('close')
    },
  }
  return {
    enabled: true,
    platform: 'darwin',
    dataDir: '/data',
    env: {},
    exec: () => Promise.reject(new Error('not used')),
    moduleDir: '/nowhere/node_modules/pkg',
    exists: (path) => path === HELPER,
    connect: (path) => {
      spawned.push(path)
      return client
    },
    trust: () => Promise.resolve({ ok: true }),
    ...overrides,
    calls,
    spawned,
  }
}

describe('checkComputerPermissions', () => {
  it('reports what the helper says, without ever asking macOS to prompt', async () => {
    const d = deps()
    const report = await checkComputerPermissions(d)
    expect(report).toEqual({ status: 'checked', accessibility: true, screenRecording: false })
    expect(d.calls).toEqual(['permissions:{}', 'close'])
    expect(d.spawned).toEqual([HELPER])
  })

  it('explains, and starts nothing, when computer use is off', async () => {
    const d = deps({ enabled: false })
    const report = await checkComputerPermissions(d)
    expect(report).toMatchObject({ status: 'unavailable' })
    expect(d.spawned).toEqual([])
  })

  it('explains, and starts nothing, on a system that is not a Mac', async () => {
    const d = deps({ platform: 'win32' })
    expect(await checkComputerPermissions(d)).toMatchObject({ status: 'unavailable' })
    expect(d.spawned).toEqual([])
  })

  it('says so when the helper is not installed', async () => {
    const d = deps({ exists: () => false })
    expect(permissionsUnavailable(d)).toContain("isn't installed")
    expect(isHelperInstalled(d)).toBe(false)
    expect(await checkComputerPermissions(d)).toMatchObject({ status: 'unavailable' })
    expect(d.spawned).toEqual([])
  })

  it('does not start a helper it does not trust', async () => {
    const d = deps({ trust: () => Promise.resolve({ ok: false, reason: 'it is a link' }) })
    const report = await checkComputerPermissions(d)
    expect(report).toMatchObject({ status: 'unavailable' })
    expect(JSON.stringify(report)).toContain('it is a link')
    expect(d.spawned).toEqual([])
  })

  it('reports a helper that does not answer, and still closes it', async () => {
    const calls: string[] = []
    const d = deps({
      connect: () => ({
        call: () => Promise.reject(new Error('boom')),
        closed: false,
        close: () => {
          calls.push('close')
        },
      }),
    })
    expect(await checkComputerPermissions(d)).toMatchObject({ status: 'unavailable' })
    expect(calls).toEqual(['close'])
  })
})
