import { describe, expect, it, vi } from 'vitest'
import { connectCore } from './connect.js'

const json =
  (body: unknown): typeof fetch =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body)))

describe('connectCore', () => {
  it('uses the mock when asked to', async () => {
    const fetchImpl = vi.fn()
    const { mock, client } = await connectCore(
      '?mock=1&speed=5',
      { baseUrl: 'http://x', token: 't' },
      fetchImpl as never,
    )
    expect(mock).toBe(true)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect((await client.health()).version).toBe('mock')
  })

  it.each([
    ['?mock=1', false],
    ['?mock=1&firstrun=1', true],
    ['?mock=1&firstrun=norun', true],
    ['?mock=1&firstrun=nomodels', true],
  ])('the mock opens setup only when asked: %s', async (search, first) => {
    const { client } = await connectCore(search, undefined, vi.fn() as never)
    expect((await client.setup.status()).firstRunNeeded).toBe(first)
  })

  it('uses the shell-injected config before anything else', async () => {
    const fetchImpl = vi.fn()
    const result = await connectCore(
      '',
      { baseUrl: 'http://127.0.0.1:9', token: 't' },
      fetchImpl as never,
    )
    expect(result.mock).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('uses the dev server config when it has a token', async () => {
    const result = await connectCore('', undefined, json({ baseUrl: '', token: 'dev' }))
    expect(result.mock).toBe(false)
  })

  it.each([
    ['null config', json(null)],
    ['a bad shape', json({ baseUrl: 1 })],
    ['a string', json('x')],
    ['an HTML page', () => Promise.resolve(new Response('<html></html>'))],
    ['a network error', () => Promise.reject(new Error('down'))],
  ])('falls back to the mock on %s', async (_name, fetchImpl) => {
    expect((await connectCore('', undefined, fetchImpl)).mock).toBe(true)
  })

  it('clamps a silly speed', async () => {
    expect((await connectCore('?mock=1&speed=abc', undefined, json(null))).mock).toBe(true)
    expect((await connectCore('?mock=1&speed=-3', undefined, json(null))).mock).toBe(true)
  })
})
