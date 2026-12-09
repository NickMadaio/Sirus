import { createToolRegistry } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createFakeTools } from './fake-tools.testing.js'
import { findPlaceholder, hasPlaceholderCall, isPlaceholderValue } from './placeholder.js'
import { resolveCall } from './resolve-call.js'

const registry = createToolRegistry(createFakeTools().tools)
const REAL = { restaurant: 'Chez Nous', party: 4, date: '2026-12-24', time: '19:00', name: 'Sam' }

describe('placeholder values', () => {
  it.each(['...', '…', '{...}', '[...]', ' <value> ', '<your city>', '<insert name here>'])(
    'flags %j',
    (value) => {
      expect(isPlaceholderValue(value)).toBe(true)
    },
  )

  it.each(['Oslo', 'wait...', '<html>', '', 5, null, undefined])('keeps %j', (value) => {
    expect(isPlaceholderValue(value)).toBe(false)
  })

  it('finds the path of a nested placeholder and nothing in real data', () => {
    expect(findPlaceholder({ a: 1, b: { c: ['x', '...'] } })).toBe('b.c.1')
    expect(findPlaceholder(REAL)).toBeUndefined()
    expect(findPlaceholder('<value>')).toBe('arguments')
  })
})

describe('placeholder calls in text', () => {
  const offered = ['book_table']

  it('catches the exact S1 example', () => {
    expect(hasPlaceholderCall('CALL: {"name":"book_table","arguments":{...}}', offered)).toBe(true)
  })

  it.each([
    'book_table args: ...',
    'book_table {"arguments": {<arguments>}}',
    "book_table parameters = '<value>'",
  ])('catches %j', (text) => {
    expect(hasPlaceholderCall(text, offered)).toBe(true)
  })

  it('leaves prose and calls with real arguments alone', () => {
    expect(hasPlaceholderCall('Use {...} for an empty object.', offered)).toBe(false)
    expect(hasPlaceholderCall('{"name":"book_table","arguments":{"name":"Sam"}}', offered)).toBe(
      false,
    )
    expect(hasPlaceholderCall('book_table arguments: {...}', ['lookup'])).toBe(false)
  })
})

describe('resolveCall and invention', () => {
  it('turns placeholder values into an error, naming the field', () => {
    const result = resolveCall(
      { name: 'book_table', arguments: { ...REAL, restaurant: '<value>' } },
      'c1',
      registry,
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toContain('restaurant is a placeholder')
  })

  it('never fills in missing required arguments', () => {
    for (const args of [{}, { restaurant: 'Chez Nous' }]) {
      const result = resolveCall({ name: 'book_table', arguments: args }, 'c1', registry)
      expect(result.ok).toBe(false)
    }
  })

  it('still accepts a complete call and coerces only what was written', () => {
    const result = resolveCall(
      { name: 'book_table', arguments: { ...REAL, party: '4' } },
      'c1',
      registry,
    )
    expect(result).toMatchObject({ ok: true, call: { input: REAL, repairs: ['coerce'] } })
  })
})
