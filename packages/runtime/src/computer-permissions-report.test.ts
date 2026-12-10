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
