import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  JsonSchemaObjectSchema,
  hasUniqueValues,
  type DeepReadonly,
} from './primitives.js'

describe('IdSchema', () => {
  it.each(['turn_1', 'a', 'call-01.x'])('accepts %s', (id) => {
    expect(IdSchema.parse(id)).toBe(id)
  })

  it.each(['', ' ', 'has space', 'x'.repeat(129)])('rejects %j', (id) => {
    expect(IdSchema.safeParse(id).success).toBe(false)
  })
})

describe('IsoTimestampSchema', () => {
  it('accepts a UTC ISO 8601 timestamp', () => {
    expect(IsoTimestampSchema.parse('2026-12-09T10:00:00.000Z')).toBe('2026-12-09T10:00:00.000Z')
  })

  it.each(['yesterday', '2026-12-09', '2026-12-09T10:00:00+01:00'])('rejects %s', (value) => {
    expect(IsoTimestampSchema.safeParse(value).success).toBe(false)
  })
})

describe('JsonObjectSchema', () => {
  it('accepts plain objects', () => {
    expect(JsonObjectSchema.parse({ a: 1, b: { c: [true] } })).toEqual({ a: 1, b: { c: [true] } })
  })

  it.each([null, [], 'x', 3])('rejects %j', (value) => {
    expect(JsonObjectSchema.safeParse(value).success).toBe(false)
  })
})

describe('JsonSchemaObjectSchema', () => {
  it('accepts an object schema and keeps unknown keywords', () => {
    const schema = { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] }
    expect(JsonSchemaObjectSchema.parse(schema)).toEqual(schema)
  })

  it('rejects a non-object schema', () => {
    expect(JsonSchemaObjectSchema.safeParse({ type: 'string' }).success).toBe(false)
  })
})

describe('DeepReadonly', () => {
  it('makes nested arrays and objects readonly', () => {
    type Shape = DeepReadonly<{ a: { b: string[] }; f: () => number }>
    expectTypeOf<Shape['a']['b']>().toEqualTypeOf<readonly string[]>()
    expectTypeOf<Shape['f']>().toEqualTypeOf<() => number>()
  })
})

describe('hasUniqueValues', () => {
  it('detects duplicates', () => {
    expect(hasUniqueValues(['a', 'b'])).toBe(true)
    expect(hasUniqueValues(['a', 'a'])).toBe(false)
    expect(hasUniqueValues([])).toBe(true)
  })
})
