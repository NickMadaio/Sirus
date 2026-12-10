import { describe, expect, it } from 'vitest'
import {
  BUILTIN_MODEL,
  BUILTIN_MODEL_LOW_MEMORY,
  builtinModelFor,
  LOW_MEMORY_BYTES,
} from './builtin-model.js'

const GIB = 1024 ** 3

describe('builtinModelFor', () => {
  it('is qwen3.5:2b on a machine with room', () => {
    expect(builtinModelFor(16 * GIB)).toEqual(BUILTIN_MODEL)
    expect(BUILTIN_MODEL.name).toBe('qwen3.5:2b')
  })

  it('is qwen3.5:0.8b at 8 GiB or less', () => {
    expect(builtinModelFor(8 * GIB).name).toBe('qwen3.5:0.8b')
    expect(builtinModelFor(LOW_MEMORY_BYTES)).toEqual(BUILTIN_MODEL_LOW_MEMORY)
    expect(builtinModelFor(8 * GIB + 1).name).toBe('qwen3.5:2b')
  })

  it('lets settings override it, whatever the memory', () => {
    expect(builtinModelFor(4 * GIB, 'my-model:7b')).toEqual({ name: 'my-model:7b', approxGb: 0 })
  })

  it('ignores a blank override', () => {
    expect(builtinModelFor(16 * GIB, '  ')).toEqual(BUILTIN_MODEL)
  })
})
