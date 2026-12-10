import { describe, expect, it } from 'vitest'
import { atLeast, decisionSupport, parseVersion } from './ollama-version.js'

const answer =
  (body: unknown, status = 200) =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }))

describe('versions', () => {
  it('parses and compares', () => {
    expect(parseVersion('v0.35.1-rc1')).toEqual([0, 35, 1])
    expect(parseVersion('nonsense')).toBeUndefined()
    expect(atLeast([0, 34, 9])).toBe(false)
    expect(atLeast([0, 35, 0])).toBe(true)
    expect(atLeast([1, 0, 0])).toBe(true)
  })
})

describe('decisionSupport', () => {
  it('says too_old below 0.35 and ok from it', async () => {
    expect(await decisionSupport('http://x', answer({ version: '0.34.2' }))).toBe('too_old')
    expect(await decisionSupport('http://x', answer({ version: '0.35.0' }))).toBe('ok')
  })
  it('is unknown when the runtime cannot say', async () => {
    expect(await decisionSupport('http://x', answer({ nope: 1 }))).toBe('unknown')
    expect(await decisionSupport('http://x', answer({}, 500))).toBe('unknown')
    expect(await decisionSupport('http://x', () => Promise.reject(new Error('down')))).toBe(
      'unknown',
    )
  })
})
