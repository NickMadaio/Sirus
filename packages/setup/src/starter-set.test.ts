import type { StarterModel } from '@sirus/app-api'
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

describe('SIRUS picks and faster Mac builds', () => {
  const mac = { platform: 'darwin', arch: 'arm64', ollamaVersion: '0.40.21' } as const
  const onMac = (gb: number, installed: readonly string[] = [], machine: object = mac) =>
    starterSetFor(gb * GIB, installed, { ...mac, ...machine }).models
  const windows = { platform: 'win32', arch: 'x64', ollamaVersion: '0.40.21' } as const
  const nineOf = (models: readonly StarterModel[]) =>
    models.find((m) => m.name.startsWith('qwen3.5:9b'))

  it('puts the SIRUS picks first, on every platform', () => {
    for (const set of [onMac(32), starterSetFor(32 * GIB, [], windows).models]) {
      const picks = set.filter((m) => m.pick === true)
      expect(picks.length).toBeGreaterThanOrEqual(3)
      expect(set.slice(0, picks.length)).toEqual(picks)
    }
  })

  it('offers the faster MLX build of the 9B pick on a 32 GB+ Apple-silicon Mac', () => {
    expect(nineOf(onMac(32))).toMatchObject({
      name: 'qwen3.5:9b-nvfp4',
      approxGb: 7.2,
      build: 'mlx',
      pick: true,
      pullCommand: 'ollama pull qwen3.5:9b-nvfp4',
    })
    expect(nineOf(onMac(32))?.hint).toMatch(/faster/i)
  })

  it('keeps the GGUF 2B and 4B picks on a big Mac, and says why', () => {
    const models = onMac(64)
    for (const name of ['qwen3.5:2b', 'qwen3.5:4b']) {
      const row = models.find((m) => m.name === name)
      expect(row?.build).toBeUndefined()
      expect(row?.hint).toMatch(/tools/i)
    }
  })

  it('never offers an MLX build whose library entry cannot call tools', () => {
    const names = onMac(128).map((m) => m.name)
    for (const name of ['qwen3.5:2b-mlx', 'qwen3.5:4b-mlx', 'qwen3.5:9b-mlx', 'qwen3.5:27b-mlx'])
      expect(names).not.toContain(name)
  })

  it('keeps the GGUF tags on a Mac under 32 GB, an Intel Mac, an old or unknown Ollama', () => {
    const noMlx = [onMac(16), onMac(24), onMac(64, [], { arch: 'x64' })]
    const oldOllama = [
      onMac(64, [], { ollamaVersion: '0.21.9' }),
      onMac(64, [], { ollamaVersion: undefined }),
      starterSetFor(64 * GIB, [], { platform: 'darwin', arch: 'arm64' }).models,
    ]
    for (const models of [...noMlx, ...oldOllama]) {
      expect(nineOf(models)?.name).toBe('qwen3.5:9b')
      expect(models.some((m) => m.build !== undefined)).toBe(false)
    }
    for (const models of noMlx) expect(models.some((m) => m.hint !== undefined)).toBe(false)
  })

  it('on Windows offers the same tags as before, with no build or hint', () => {
    for (const gb of [8, 16, 32, 64, 128]) {
      const before = starterSetFor(gb * GIB, ['qwen3.5:4b'])
      const win = starterSetFor(gb * GIB, ['qwen3.5:4b'], windows)
      expect(win).toEqual(before)
      expect(new Set(win.models.map((m) => m.name))).toEqual(
        new Set(SUGGESTIONS.filter((m) => m.approxGb <= gb * 0.6).map((m) => m.name)),
      )
      for (const m of win.models) {
        expect(m).not.toHaveProperty('build')
        expect(m).not.toHaveProperty('hint')
        expect(m).not.toHaveProperty('installedAs')
      }
    }
  })

  it('counts any build of the same size as installed, and says which one is there', () => {
    const models = onMac(32, ['qwen3.5:9b', 'qwen3.5:4b-mtp-q4_K_M', 'qwen3.5:2b'])
    expect(nineOf(models)).toMatchObject({ installed: true, installedAs: 'qwen3.5:9b' })
    expect(models.find((m) => m.name === 'qwen3.5:4b')).toMatchObject({
      installed: true,
      installedAs: 'qwen3.5:4b-mtp-q4_K_M',
    })
    expect(models.find((m) => m.name === 'qwen3.5:2b')).not.toHaveProperty('installedAs')
  })

  it('counts the MLX build as installed for the GGUF suggestion on a smaller Mac', () => {
    expect(nineOf(onMac(16, ['qwen3.5:9b-nvfp4']))).toMatchObject({
      name: 'qwen3.5:9b',
      installed: true,
      installedAs: 'qwen3.5:9b-nvfp4',
    })
  })
})
