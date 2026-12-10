import { describe, expect, it } from 'vitest'
import type { HelperClient } from '@sirus/computer'
import { createComputerKit } from './computer-kit.js'

function helperAnswering(answer: { accessibility: boolean; screenRecording: boolean } | Error) {
  const calls: unknown[] = []
  const client = {
    closed: false,
    close: () => undefined,
    call: (method: string, params: unknown) => {
      calls.push([method, params])
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
    },
  } as unknown as HelperClient
  return { client, calls }
}

// Both switches are OFF in every kit here: a permission can be looked at and asked for whatever
// the user has chosen about computer use or screen viewing.
function kit(helper: HelperClient, platform: NodeJS.Platform = 'darwin') {
  return createComputerKit({
    availability: { available: false, reason: 'off' },
    dataDir: '/data',
    helperPath: undefined,
    env: {},
    moduleDir: '/m',
    clock: { now: () => 0 },
    connect: () => helper,
    exists: () => true,
    exec: () => Promise.reject(new Error('no exec')),
    platform,
    trust: () => Promise.resolve({ ok: true }),
  })
}

describe('computer permissions status', () => {
  it('reports both permissions with a check only, even with computer use off', async () => {
    const helper = helperAnswering({ accessibility: true, screenRecording: false })
    expect(await kit(helper.client).permissions()).toEqual({
      status: 'checked',
      accessibility: true,
      screenRecording: false,
    })
    expect(helper.calls).toEqual([['permissions', {}]])
  })

  it('says why when this is not a Mac or the helper cannot answer', async () => {
    const none = helperAnswering({ accessibility: true, screenRecording: true })
    expect(await kit(none.client, 'win32').permissions()).toMatchObject({ status: 'unavailable' })
    expect(none.calls).toEqual([])
    const broken = helperAnswering(new Error('The SIRUS helper was not found.'))
    expect(await kit(broken.client).permissions()).toEqual({
      status: 'unavailable',
      reason: 'The SIRUS helper was not found.',
    })
  })
})

describe('asking for one permission', () => {
  it('prompts for accessibility only', async () => {
    const helper = helperAnswering({ accessibility: false, screenRecording: false })
    await kit(helper.client).requestPermission('accessibility')
    expect(helper.calls).toEqual([['permissions', { accessibility: true }]])
  })

  it('prompts for screen recording only, and returns the fresh status', async () => {
    const helper = helperAnswering({ accessibility: true, screenRecording: true })
    expect(await kit(helper.client).requestPermission('screenRecording')).toEqual({
      status: 'checked',
      accessibility: true,
      screenRecording: true,
    })
    expect(helper.calls).toEqual([['permissions', { screen: true }]])
  })

  it('does nothing off a Mac', async () => {
    const helper = helperAnswering({ accessibility: true, screenRecording: true })
    expect(await kit(helper.client, 'linux').requestPermission('accessibility')).toMatchObject({
      status: 'unavailable',
    })
    expect(helper.calls).toEqual([])
  })
})

describe('a fresh helper for every permission question', () => {
  it('starts and closes one helper per check, so Screen Recording is read anew', async () => {
    let opened = 0
    let closed = 0
    const client = {
      closed: false,
      close: () => {
        closed += 1
      },
      call: () => Promise.resolve({ accessibility: true, screenRecording: true }),
    } as unknown as HelperClient
    const k = createComputerKit({
      availability: { available: false, reason: 'off' },
      dataDir: '/data',
      helperPath: undefined,
      env: {},
      moduleDir: '/m',
      clock: { now: () => 0 },
      connect: () => {
        opened += 1
        return client
      },
      exists: () => true,
      exec: () => Promise.reject(new Error('no exec')),
      platform: 'darwin',
      trust: () => Promise.resolve({ ok: true }),
    })
    await k.permissions()
    await k.permissions()
    expect([opened, closed]).toEqual([2, 2])
  })

  it('resets the macOS entries, then reads the status again', async () => {
    const ran: string[] = []
    const helper = helperAnswering({ accessibility: false, screenRecording: false })
    const k = createComputerKit({
      availability: { available: false, reason: 'off' },
      dataDir: '/data',
      helperPath: undefined,
      env: {},
      moduleDir: '/m',
      clock: { now: () => 0 },
      connect: () => helper.client,
      exists: () => true,
      exec: (command, args) => {
        ran.push(`${command} ${args.join(' ')}`)
        return Promise.resolve({ code: 0, stdout: '', stderr: '' })
      },
      platform: 'darwin',
      trust: () => Promise.resolve({ ok: true }),
    })
    expect(await k.resetPermissions()).toMatchObject({ status: 'checked' })
    expect(ran).toHaveLength(4)
    expect(helper.calls).toEqual([['permissions', {}]])
  })
})

function kitWith(
  client: HelperClient,
  extra: Partial<Parameters<typeof createComputerKit>[0]> = {},
) {
  return createComputerKit({
    availability: { available: false, reason: 'off' },
    dataDir: '/data',
    helperPath: undefined,
    env: {},
    moduleDir: '/m',
    clock: { now: () => 0 },
    connect: () => client,
    exists: () => true,
    exec: () => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
    platform: 'darwin',
    trust: () => Promise.resolve({ ok: true }),
    ...extra,
  })
}

describe('permission questions: lifecycle', () => {
  it('closes the fresh helper when it fails', async () => {
    let closed = 0
    const client = {
      closed: false,
      close: () => {
        closed += 1
      },
      call: () => Promise.reject(new Error('timed out')),
    } as unknown as HelperClient
    expect(await kitWith(client).permissions()).toEqual({
      status: 'unavailable',
      reason: 'timed out',
    })
    expect(closed).toBe(1)
  })

  it('closes the fresh helper when the request is aborted', async () => {
    let closed = 0
    const client = {
      closed: false,
      close: () => {
        closed += 1
      },
      call: (_m: string, _p: unknown, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => {
            reject(new Error('aborted'))
          })
        }),
    } as unknown as HelperClient
    const controller = new AbortController()
    const pending = kitWith(client).requestPermission('accessibility', controller.signal)
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    expect(await pending).toMatchObject({ status: 'unavailable' })
    expect(closed).toBe(1)
  })

  it('one spawn for overlapping checks', async () => {
    let opened = 0
    let release: () => void = () => undefined
    let gate = true
    const client = {
      closed: false,
      close: () => undefined,
      call: () =>
        gate
          ? new Promise((resolve) => {
              release = () => {
                gate = false
                resolve({ accessibility: true, screenRecording: true })
              }
            })
          : Promise.resolve({ accessibility: true, screenRecording: true }),
    } as unknown as HelperClient
    const k = kitWith(client, {
      connect: () => {
        opened += 1
        return client
      },
    })
    const all = Promise.all([k.permissions(), k.permissions(), k.permissions()])
    await new Promise((resolve) => setTimeout(resolve, 0))
    release()
    const reports = await all
    expect(opened).toBe(1)
    expect(reports[0]).toBe(reports[1])
    await k.permissions()
    expect(opened).toBe(2)
  })

  it('shares one reset between overlapping presses and replaces the long-lived helper', async () => {
    let tccRuns = 0
    const closes: number[] = []
    const make = (): HelperClient => {
      const index = closes.length
      closes.push(0)
      return {
        closed: false,
        close: () => {
          closes[index] = (closes[index] ?? 0) + 1
        },
        call: () => Promise.resolve({ accessibility: false, screenRecording: false }),
      } as unknown as HelperClient
    }
    const k = kitWith(make(), {
      availability: { available: true },
      connect: make,
      exec: () => {
        tccRuns += 1
        return Promise.resolve({ code: 0, stdout: '', stderr: '' })
      },
    })
    // Starts the long-lived helper (the first one made by `connect`).
    await k.windowTitle?.({ name: 'Mail', bundleId: 'com.apple.mail' }).catch(() => undefined)
    const longLived = closes.length - 1
    expect(k.helperRunning).toBe(true)
    const [a, b] = await Promise.all([k.resetPermissions(), k.resetPermissions()])
    expect(a).toBe(b)
    expect(tccRuns).toBe(4)
    expect(closes[longLived]).toBe(1)
    expect(k.helperRunning).toBe(false)
  })
})
