import { describe, expect, it } from 'vitest'
import { chatProblem, keepAliveSeconds, originAllowed } from '../scripts/measure-guard.mjs'

const expected = { model: 'm:4b', ctx: 16_384, remainingSeconds: 600 }
const good = { model: 'm:4b', options: { num_ctx: 16_384 }, keep_alive: 1800 }

describe('keepAliveSeconds', () => {
  it.each([
    [300, 300],
    ['300', 300],
    ['5m', 300],
    ['1h30m', 5400],
    ['1500ms', 1.5],
    ['0ms', 0],
    ['0.0s', 0],
    ['00', 0],
    [0, 0],
    [-1, Infinity],
    ['-1', Infinity],
    ['-1m', Infinity],
  ])('reads %j as %j', (value, seconds) => {
    expect(keepAliveSeconds(value)).toBe(seconds)
  })

  it.each([['soon'], [''], ['5 minutes'], [null], [undefined], [Number.NaN]])(
    'cannot read %j',
    (value) => {
      expect(keepAliveSeconds(value)).toBeUndefined()
    },
  )
})

describe('originAllowed', () => {
  const allowed = new Set(['http://127.0.0.1:11434', 'http://127.0.0.1:5000'])
  it('compares by origin, not by prefix', () => {
    expect(originAllowed('http://127.0.0.1:11434/api/chat', allowed)).toBe(true)
    expect(originAllowed('http://127.0.0.1:5000/api/health', allowed)).toBe(true)
    expect(originAllowed('http://127.0.0.1:11434.evil.test/api/chat', allowed)).toBe(false)
    expect(originAllowed('http://localhost:11434/api/chat', allowed)).toBe(false)
    expect(originAllowed('https://example.com/', allowed)).toBe(false)
    expect(originAllowed('not a url', allowed)).toBe(false)
  })
})

describe('chatProblem', () => {
  it('lets a request that matches through', () => {
    expect(chatProblem(good, expected)).toBeUndefined()
    expect(chatProblem({ ...good, keep_alive: '10m' }, expected)).toBeUndefined()
  })

  it.each([
    ['another model', { model: 'other' }],
    ['another context', { options: { num_ctx: 8192 } }],
    ['no context', { options: {} }],
    ['an omitted keep_alive', { keep_alive: undefined }],
    ['keep_alive 0', { keep_alive: 0 }],
    ['keep_alive "0"', { keep_alive: '0' }],
    ['keep_alive "0ms"', { keep_alive: '0ms' }],
    ['keep_alive "0.0s"', { keep_alive: '0.0s' }],
    ['keep_alive "00"', { keep_alive: '00' }],
    ['an unreadable keep_alive', { keep_alive: 'later' }],
    ['a keep_alive shorter than the time left', { keep_alive: 300 }],
  ])('refuses %s', (_label, patch) => {
    expect(chatProblem({ ...good, ...patch }, expected)).toEqual(expect.any(String))
  })
})
