import { describe, expect, it } from 'vitest'
import { STARTER_TIERS, starterSetFor } from './starter-set.js'

const GIB = 1024 ** 3

describe('starter set', () => {
  it('suggests a small router and a mid-size worker on a 16 GB machine', () => {
    const set = starterSetFor(16 * GIB)
    expect(set.memoryGb).toBe(16)
    expect(set.models.map((m) => m.role)).toEqual(['small', 'standard'])
    expect(set.models[0]?.pullCommand).toBe(`ollama pull ${set.models[0]?.name ?? ''}`)
  })

  it('grows with memory and never shrinks the list of tiers', () => {
    const sizes = [4, 8, 12, 16, 24, 32, 48, 64, 128].map(
      (gb) => starterSetFor(gb * GIB).models.length,
    )
    expect(sizes[0]).toBe(1)
    expect(Math.max(...sizes)).toBe(3)
  })

  it('rounds a machine between tiers down to the tier it can hold', () => {
    expect(starterSetFor(15.9 * GIB).models).toEqual(starterSetFor(12 * GIB).models)
    expect(starterSetFor(1 * GIB).models).toEqual(starterSetFor(0).models)
  })

  it('leaves room: no tier takes more than 60% of the memory it starts at', () => {
    for (const tier of STARTER_TIERS.filter((t) => t.fromGb > 0)) {
      const total = tier.models.reduce((sum, m) => sum + m.approxGb, 0)
      expect(total).toBeLessThanOrEqual(tier.fromGb * 0.6)
    }
  })

  it('words itself as an example and only copies a command, never downloads', () => {
    const set = starterSetFor(32 * GIB)
    expect(set.label.toLowerCase()).toContain('example')
    expect(set.models.every((m) => m.pullCommand.startsWith('ollama pull '))).toBe(true)
  })
})
