import { describe, expect, it } from 'vitest'
import { IdSchema } from './primitives.js'
import { createSequentialIdGen, randomIdGen } from './id-gen.js'

describe('createSequentialIdGen', () => {
  it('numbers ids per prefix, starting at 1', () => {
    const ids = createSequentialIdGen()
    expect([ids.next('turn'), ids.next('call'), ids.next('turn')]).toEqual([
      'turn_1',
      'call_1',
      'turn_2',
    ])
  })

  it('keeps separate generators independent', () => {
    const a = createSequentialIdGen()
    const b = createSequentialIdGen()
    a.next('x')
    expect(b.next('x')).toBe('x_1')
  })
})

describe('randomIdGen', () => {
  it('returns unique ids that are valid contract ids', () => {
    const first = randomIdGen.next('turn')
    const second = randomIdGen.next('turn')
    expect(first).not.toBe(second)
    expect(first.startsWith('turn_')).toBe(true)
    expect(IdSchema.safeParse(first).success).toBe(true)
  })
})
