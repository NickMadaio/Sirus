import { describe, expect, it } from 'vitest'
import { REDACTED, createRedactionRules, redact, redactValue } from './redact.js'
import { record } from './test-support.js'

const masked = (data: Record<string, unknown>, rules = createRedactionRules()) =>
  redact(record('t1', data), rules).data

describe('redact', () => {
  it.each([
    ['sk key', 'use sk-abc123DEF456ghi789 now', `use ${REDACTED} now`],
    // Built at runtime so secret scanners don't flag the fixture.
    ['github token', ['ghp', 'abcdefghij1234567890'].join('_'), REDACTED],
    ['bearer', 'Authorization: Bearer abc.def-123_xyz==', `Authorization: ${REDACTED}`],
    ['lowercase bearer', 'bearer abcdefgh12345', REDACTED],
    ['plain text', 'nothing secret here', 'nothing secret here'],
    ['short sk', 'sk-1', 'sk-1'],
  ])('masks %s inside strings', (_name, input, expected) => {
    expect(masked({ text: input }).text).toBe(expected)
  })

  it.each([
    'token',
    'accessToken',
    'client_secret',
    'password',
    'dbPassword',
    'apiKey',
    'API_KEY',
    'api-key',
    'Authorization',
  ])('masks the value of key %s', (key) => {
    expect(masked({ [key]: { nested: 1 } })[key]).toBe(REDACTED)
  })

  it.each(['tokens', 'promptTokens', 'name', 'keyboard'])('keeps the value of key %s', (key) => {
    expect(masked({ [key]: 42 })[key]).toBe(42)
  })

  it('walks nested objects and arrays', () => {
    const out = masked({ list: [{ password: 'x' }, 'sk-abcdefgh1234', 7, null, true] })
    expect(out.list).toEqual([{ password: REDACTED }, REDACTED, 7, null, true])
  })

  it('applies extra keys (case-insensitive, exact) and extra values', () => {
    const rules = createRedactionRules({ keys: ['Cookie'], values: ['hunter2', ''] })
    const out = masked({ cookie: 'a=b', cookies: 'kept', note: 'pw hunter2 and hunter2' }, rules)
    expect(out).toEqual({
      cookie: REDACTED,
      cookies: 'kept',
      note: `pw ${REDACTED} and ${REDACTED}`,
    })
  })

  it('does not change the input and keeps the envelope', () => {
    const input = record('t1', { token: 'abc' })
    const out = redact(input)
    expect(input.data.token).toBe('abc')
    expect(out).toMatchObject({ turnId: 't1', kind: 'tool.call', ts: input.ts })
  })

  it('is stable on repeated use of global patterns', () => {
    const first = masked({ a: 'sk-abcdefgh1234', b: 'sk-abcdefgh1234' })
    expect(first).toEqual({ a: REDACTED, b: REDACTED })
  })

  it('redactValue masks a bare value', () => {
    expect(redactValue('Bearer abcdefgh1234')).toBe(REDACTED)
  })

  it('adds the g flag to custom value patterns', () => {
    const rules = { ...createRedactionRules(), valuePatterns: [/xx\d/i] }
    expect(redactValue('xx1 and XX2', rules)).toBe(`${REDACTED} and ${REDACTED}`)
  })
})
