import { describe, expect, it } from 'vitest'
import { FAKE_TOOLS } from './fake-tools.js'
import { validateArgs } from './validate-args.js'

const schema = FAKE_TOOLS.book_table.parameters
const good = { restaurant: 'x', party_size: 2, outdoor: true, seating: 'bar', dietary: ['a'] }

describe('validateArgs', () => {
  it('accepts exact types', () => {
    expect(validateArgs(schema, good)).toEqual([])
  })

  it('reports missing required fields', () => {
    expect(validateArgs(schema, { restaurant: 'x' })).toContain('party_size is missing')
  })

  it.each([
    ['a string where an integer is expected', { party_size: '2' }],
    ['a float where an integer is expected', { party_size: 2.5 }],
    ['a string where a boolean is expected', { outdoor: 'true' }],
    ['an enum value outside the list', { seating: 'sofa' }],
    ['a non-array list', { dietary: 'vegan' }],
    ['a list of the wrong item type', { dietary: [1] }],
    ['a number that is not finite', { party_size: Infinity }],
  ])('rejects %s', (_label, patch) => {
    expect(validateArgs(schema, { ...good, ...patch }).length).toBeGreaterThan(0)
  })

  it('ignores unknown fields and checks objects and numbers', () => {
    const loose = {
      type: 'object' as const,
      properties: { o: { type: 'object' }, n: { type: 'number' }, x: {} },
    }
    expect(validateArgs(loose, { extra: 1, o: {}, n: 1.5, x: 'anything' })).toEqual([])
    expect(validateArgs(loose, { o: [] })).toHaveLength(1)
  })

  it('accepts a schema with no properties or required list', () => {
    expect(validateArgs({ type: 'object' }, { a: 1 })).toEqual([])
  })
})
