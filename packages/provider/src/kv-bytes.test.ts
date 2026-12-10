import { describe, expect, it } from 'vitest'
import { estimateKvBytesPerToken } from './memory-check.js'
import { kvBytesPerToken } from './ollama-models.js'

const KIB = 1024
const GIB = 1024 ** 3

const llama3b = {
  'general.architecture': 'llama',
  'llama.block_count': 28,
  'llama.attention.head_count': 24,
  'llama.attention.head_count_kv': 8,
  'llama.embedding_length': 3072,
}

describe('kvBytesPerToken from /api/show model_info', () => {
  it('is layers x KV heads x (key + value head size) x 2 bytes', () => {
    // 28 layers x 8 KV heads x (128 + 128) x 2 bytes
    expect(kvBytesPerToken(llama3b)).toBe(28 * 8 * 256 * 2)
  })

  it('uses explicit key and value lengths when the model has them', () => {
    const info = {
      ...llama3b,
      'llama.attention.key_length': 64,
      'llama.attention.value_length': 32,
    }
    expect(kvBytesPerToken(info)).toBe(28 * 8 * 96 * 2)
  })

  it('sums a per-layer list of KV heads', () => {
    const info = { ...llama3b, 'llama.attention.head_count_kv': [8, 8, 0, 8] }
    expect(kvBytesPerToken({ ...info, 'llama.block_count': 4 })).toBe(24 * 256 * 2)
  })

  it('is undefined when the architecture is not reported or a number is missing', () => {
    expect(kvBytesPerToken(undefined)).toBeUndefined()
    expect(kvBytesPerToken({})).toBeUndefined()
    expect(kvBytesPerToken({ 'general.architecture': 'llama' })).toBeUndefined()
    expect(kvBytesPerToken({ ...llama3b, 'llama.block_count': 'many' })).toBeUndefined()
    expect(
      kvBytesPerToken({ ...llama3b, 'llama.attention.head_count_kv': [8, 'x'] }),
    ).toBeUndefined()
  })
})

describe('estimateKvBytesPerToken (no architecture)', () => {
  it('grows with the weights and stays within bounds', () => {
    expect(estimateKvBytesPerToken(0.4 * GIB)).toBeLessThan(estimateKvBytesPerToken(2 * GIB))
    expect(estimateKvBytesPerToken(2 * GIB)).toBeLessThan(estimateKvBytesPerToken(20 * GIB))
    expect(estimateKvBytesPerToken(0)).toBe(48 * KIB)
    expect(estimateKvBytesPerToken(500 * GIB)).toBe(320 * KIB)
  })

  it('is not below the real figure for common sizes (stays conservative)', () => {
    // A 3B llama really costs ~112 KiB per token, an 8B ~128 KiB.
    expect(estimateKvBytesPerToken(2 * GIB)).toBeGreaterThanOrEqual(96 * KIB)
    expect(estimateKvBytesPerToken(4.9 * GIB)).toBeGreaterThanOrEqual(128 * KIB)
  })
})
