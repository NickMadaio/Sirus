import { describe, expect, it } from 'vitest'
import { availableMemoryBytes, parseVmStat } from './memory.js'
import type { ExecFn } from './types.js'

const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               10000.
Pages active:                            300000.
Pages inactive:                           20000.
Pages speculative:                         5000.
Pages throttled:                              0.
Pages wired down:                         90000.
Pages purgeable:                           2000.
"Translation faults":                 123456789.
Pages occupied by compressor:             40000.
`

describe('parseVmStat', () => {
  it('adds free, inactive and speculative pages times the page size', () => {
    expect(parseVmStat(VM_STAT)).toBe((10000 + 20000 + 5000) * 16384)
  })

  it('does not count purgeable pages again: they are already inside inactive or active', () => {
    const real = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                3612.
Pages active:                            519880.
Pages inactive:                          505391.
Pages speculative:                         9514.
Pages throttled:                              0.
Pages wired down:                        156118.
Pages purgeable:                          61203.
"Translation faults":                1923346570.
Pages occupied by compressor:            583009.
`
    expect(parseVmStat(real)).toBe((3612 + 505391 + 9514) * 16384)
  })

  it('falls back to 4096 bytes when no page size is stated', () => {
    expect(parseVmStat('Pages free: 100.\nPages inactive: 50.\n')).toBe(150 * 4096)
  })

  it('is undefined when the text is not vm_stat output', () => {
    expect(parseVmStat('nothing useful')).toBeUndefined()
    expect(parseVmStat('')).toBeUndefined()
  })
})

describe('availableMemoryBytes', () => {
  const exec =
    (stdout: string, code: number | null = 0): ExecFn =>
    () =>
      Promise.resolve({ code, stdout, stderr: '' })

  it('reads vm_stat on macOS', async () => {
    const bytes = await availableMemoryBytes({
      platform: 'darwin',
      exec: exec(VM_STAT),
      freemem: () => 1,
    })
    expect(bytes).toBe(35000 * 16384)
  })

  it('uses the OS free-memory figure elsewhere, without running anything', async () => {
    const failing: ExecFn = () => Promise.reject(new Error('must not run'))
    const bytes = await availableMemoryBytes({
      platform: 'win32',
      exec: failing,
      freemem: () => 5_000,
    })
    expect(bytes).toBe(5_000)
  })

  it('falls back to the OS figure when vm_stat fails or cannot be read', async () => {
    const run = (e: ExecFn) =>
      availableMemoryBytes({ platform: 'darwin', exec: e, freemem: () => 7 })
    expect(await run(exec('garbage'))).toBe(7)
    expect(await run(exec(VM_STAT, 1))).toBe(7)
    expect(await run(() => Promise.reject(new Error('nope')))).toBe(7)
  })
})
