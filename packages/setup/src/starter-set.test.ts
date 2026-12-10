import { describe, expect, it } from 'vitest'
import { SUGGESTIONS, starterSetFor } from './starter-set.js'

const GIB = 1024 ** 3
const names = (gb: number, installed: readonly string[] = []): readonly string[] =>
  starterSetFor(gb * GIB, installed).models.map((m) => m.name)

describe('suggested models', () => {
  it('suggests the qwen sizes, a coder and a vision model on a 16 GB machine', () => {
    const set = starterSetFor(16 * GIB)
    expect(set.memoryGb).toBe(16)
    expect(set.models.map((m) => m.name)).toEqual(
      expect.arrayContaining(['qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b']),
    )
    expect(set.models.some((m) => m.kind === 'coder')).toBe(true)
    expect(set.models.some((m) => m.kind === 'vision')).toBe(true)
    expect(set.models[0]?.pullCommand).toBe(`ollama pull ${set.models[0]?.name ?? ''}`)
  })

  it('grows with memory: more room, more (and bigger) suggestions', () => {
    const counts = [8, 16, 32, 64, 128].map((gb) => names(gb).length)
    expect([...counts].sort((a, b) => a - b)).toEqual(counts)
    expect(counts[0]).toBeLessThan(counts[4] ?? 0)
    expect(names(8)).not.toContain('qwen3.5:9b')
    expect(names(32)).toContain('qwen3.5:27b')
  })

  it('never suggests a model above 60% of the memory, but always something', () => {
    for (const gb of [8, 16, 24, 32, 64]) {
      for (const m of starterSetFor(gb * GIB).models)
        expect(m.approxGb).toBeLessThanOrEqual(gb * 0.6)
    }
    expect(names(1)).toEqual(['qwen3.5:2b'])
    expect(starterSetFor(1 * GIB).models[0]?.fit).toBe('tight')
  })

  it('marks a close fit as tight and a roomy one as comfortable', () => {
    const set = starterSetFor(16 * GIB)
    expect(set.models.find((m) => m.name === 'qwen3.5:2b')?.fit).toBe('comfortable')
    expect(set.models.find((m) => m.name === 'qwen3.5:9b')?.fit).toBe('tight')
  })

  it('marks the ones already installed', () => {
    const set = starterSetFor(16 * GIB, ['qwen3.5:4b', 'something-else:7b'])
    expect(set.models.filter((m) => m.installed).map((m) => m.name)).toEqual(['qwen3.5:4b'])
  })

  it('counts a quantization or :latest alias of a suggestion as installed, but not another size', () => {
    const set = starterSetFor(16 * GIB, ['qwen3.5:9b-q4_K_M', 'qwen3.5:4b:latest', 'qwen3.5:2bx'])
    expect(set.models.filter((m) => m.installed).map((m) => m.name)).toEqual([
      'qwen3.5:4b',
      'qwen3.5:9b',
    ])
  })

  it('has no built-in 2b: every suggestion is just that, a suggestion', () => {
    expect(SUGGESTIONS.length).toBeGreaterThan(5)
    expect(starterSetFor(16 * GIB).label.toLowerCase()).toContain('example')
  })
})
