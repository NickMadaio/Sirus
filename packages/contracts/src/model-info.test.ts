import { describe, expect, it } from 'vitest'
import {
  LoadedModelSchema,
  ModelDetailsSchema,
  ModelInfoSchema,
  ModelRefSchema,
} from './model-info.js'

const digest = '6488c96fa5faab64bb65cbd30d4289e20e6130ef535a93ef9a49f42eda893ea7'

describe('ModelRefSchema', () => {
  it('names a model on a provider', () => {
    const ref = { provider: 'ollama', name: 'qwen3.5:9b' }
    expect(ModelRefSchema.parse(ref)).toEqual(ref)
  })

  it('rejects an empty name', () => {
    expect(ModelRefSchema.safeParse({ provider: 'ollama', name: '' }).success).toBe(false)
  })
})

describe('ModelInfoSchema', () => {
  const info = { name: 'qwen3.5:9b', digest, sizeBytes: 6_600_000_000 }

  it('accepts the minimal entry', () => {
    expect(ModelInfoSchema.parse(info)).toEqual(info)
  })

  it('accepts optional metadata', () => {
    const full = {
      ...info,
      modifiedAt: '2026-12-01T09:00:00.000Z',
      family: 'qwen35',
      parameterSize: '9.7B',
      quantization: 'Q4_K_M',
    }
    expect(ModelInfoSchema.parse(full)).toEqual(full)
  })

  it.each([
    ['negative size', { sizeBytes: -1 }],
    ['bad digest', { digest: 'has space' }],
  ])('rejects %s', (_label, patch) => {
    expect(ModelInfoSchema.safeParse({ ...info, ...patch }).success).toBe(false)
  })
})

describe('LoadedModelSchema', () => {
  const loaded = {
    name: 'qwen3.5:9b',
    digest,
    sizeBytes: 7_100_000_000,
    vramBytes: 7_100_000_000,
    contextLength: 32768,
    expiresAt: '2026-12-09T10:05:00.000Z',
  }

  it('accepts a resident model', () => {
    expect(LoadedModelSchema.parse(loaded)).toEqual(loaded)
  })

  it.each([
    ['zero context', { contextLength: 0 }],
    ['missing expiresAt', { expiresAt: undefined }],
  ])('rejects %s', (_label, patch) => {
    expect(LoadedModelSchema.safeParse({ ...loaded, ...patch }).success).toBe(false)
  })
})

describe('ModelDetailsSchema', () => {
  const details = {
    name: 'qwen3.5:9b',
    families: ['qwen35'],
    parameterSize: '9.7B',
    quantization: 'Q4_K_M',
    capabilities: { tools: true, vision: true, thinking: true, embedding: false },
    maxContext: 262144,
  }

  it('accepts runtime-reported details', () => {
    expect(ModelDetailsSchema.parse(details)).toEqual(details)
  })

  it('requires every capability flag', () => {
    const capabilities = { tools: true, vision: false, thinking: false }
    expect(ModelDetailsSchema.safeParse({ ...details, capabilities }).success).toBe(false)
  })
})
