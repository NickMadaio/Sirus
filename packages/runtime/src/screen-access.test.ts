import { describe, expect, it } from 'vitest'
import type { HelperClient } from '@sirus/computer'
import { createComputerKit, type ComputerKitOptions } from './computer-kit.js'

const helperAnswering = (screenRecording: boolean | Error) => {
  const calls: unknown[] = []
  const client = {
    closed: false,
    close: () => undefined,
    call: (method: string, params: unknown) => {
      calls.push([method, params])
      return screenRecording instanceof Error
        ? Promise.reject(screenRecording)
        : Promise.resolve({ accessibility: true, screenRecording })
    },
  } as unknown as HelperClient
  return { client, calls }
}

function kit(screenOn: boolean, helper: HelperClient, platform: NodeJS.Platform = 'darwin') {
  const options: ComputerKitOptions = {
    availability: { available: false, reason: 'off' },
    screenAvailability: screenOn
      ? { available: true }
      : { available: false, reason: 'Screen viewing is off.' },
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
  }
  return createComputerKit(options)
}

describe('screen access status', () => {
  it('says allowed or not granted, asking with a check only (never a prompt)', async () => {
    const yes = helperAnswering(true)
    expect(await kit(true, yes.client).screenAccess()).toEqual({ status: 'allowed' })
    expect(yes.calls).toEqual([['permissions', {}]])
    const no = helperAnswering(false)
    expect(await kit(true, no.client).screenAccess()).toEqual({ status: 'not_granted' })
  })

  it('does not start the helper when screen viewing is off, and says why', async () => {
    const helper = helperAnswering(true)
    const report = await kit(false, helper.client).screenAccess()
    expect(report).toEqual({ status: 'unavailable', detail: 'Screen viewing is off.' })
    expect(helper.calls).toEqual([])
  })

  it('says unavailable when the helper cannot answer', async () => {
    const helper = helperAnswering(new Error('The SIRUS helper was not found.'))
    expect(await kit(true, helper.client).screenAccess()).toEqual({
      status: 'unavailable',
      detail: 'The SIRUS helper was not found.',
    })
  })
})

describe('screen access request', () => {
  it('asks the helper with the prompt flag', async () => {
    const helper = helperAnswering(false)
    expect(await kit(true, helper.client).requestScreenAccess()).toEqual({
      status: 'not_granted',
    })
    expect(helper.calls).toEqual([['permissions', { screen: true }]])
  })

  it('skips the prompt when already allowed', async () => {
    const helper = helperAnswering(true)
    expect(await kit(true, helper.client).requestScreenAccess()).toEqual({ status: 'allowed' })
  })

  it('does not start the helper when screen viewing is off', async () => {
    const helper = helperAnswering(true)
    expect(await kit(false, helper.client).requestScreenAccess()).toEqual({
      status: 'unavailable',
      detail: 'Screen viewing is off.',
    })
    expect(helper.calls).toEqual([])
  })

  it('says unavailable when the helper cannot answer', async () => {
    const helper = helperAnswering(new Error('gone'))
    expect(await kit(true, helper.client).requestScreenAccess()).toEqual({
      status: 'unavailable',
      detail: 'gone',
    })
  })
})
