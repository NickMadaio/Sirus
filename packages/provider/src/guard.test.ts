import { describe, expect, it } from 'vitest'
import { SirusError } from '@sirus/contracts'
import { createGuard, mapNetworkError } from './guard.js'

describe('mapNetworkError', () => {
  it('maps ECONNREFUSED anywhere in the cause chain to provider_unreachable', () => {
    const error = new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } })
    expect(mapNetworkError(error)).toMatchObject({ code: 'provider_unreachable', retryable: true })
  })
  it('maps a bare fetch failure to provider_unreachable', () => {
    expect(mapNetworkError(new TypeError('fetch failed')).code).toBe('provider_unreachable')
  })
  it('passes SirusErrors through and wraps the rest as internal', () => {
    const own = new SirusError('model_not_found', 'x')
    expect(mapNetworkError(own)).toBe(own)
    expect(mapNetworkError(new Error('boom')).code).toBe('internal')
  })
})

describe('createGuard', () => {
  it('reports cancelled when the caller aborts, including before the call starts', async () => {
    const controller = new AbortController()
    controller.abort()
    const guard = createGuard(controller.signal)
    await expect(guard.race(new Promise(() => undefined))).rejects.toBeDefined()
    expect(guard.fail(new Error('x')).code).toBe('cancelled')
    guard.dispose()
  })
  it('reports timeout with the phase when the timer fires', async () => {
    const guard = createGuard()
    guard.arm(5, 'first byte')
    await expect(guard.race(new Promise(() => undefined))).rejects.toBeDefined()
    expect(guard.fail(new Error('x'))).toMatchObject({
      code: 'timeout',
      details: { phase: 'first byte', ms: 5 },
    })
    guard.dispose()
  })
  it('disarm stops the timer, so a later wait is not timed out', async () => {
    const guard = createGuard()
    guard.arm(5, 'the next chunk')
    guard.disarm()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(guard.signal.aborted).toBe(false)
    guard.dispose()
  })
  it('re-arming replaces the earlier timer', async () => {
    const guard = createGuard()
    guard.arm(5, 'a')
    guard.arm(10_000, 'b')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(guard.signal.aborted).toBe(false)
    guard.dispose()
  })
})
