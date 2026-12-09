import { ModelProfileSchema } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createDefaultProfile } from './default-profile.js'

const info = {
  name: 'tiny-model:3b',
  digest: 'a'.repeat(64),
  sizeBytes: 2_000_000_000,
  parameterSize: '3B',
} as const

const base = { info, runtimeId: 'ollama-local', runtimeKind: 'ollama', probedAtMs: 0 } as const

describe('createDefaultProfile', () => {
  it('is a valid, cautious json-mode profile', () => {
    const profile = createDefaultProfile(base)
    expect(ModelProfileSchema.parse(profile)).toEqual(profile)
    expect(profile.callMode).toBe('json')
    expect(profile.notes[0]).toMatch(/not been probed/)
  })

  it('marks thinking as switchable when the runtime reports it', () => {
    expect(createDefaultProfile({ ...base, thinkingCapable: true }).thinking).toBe('optional')
  })

  it('claims no thinking when the runtime does not report it', () => {
    expect(createDefaultProfile(base).thinking).toBe('none')
    expect(createDefaultProfile({ ...base, thinkingCapable: false }).thinking).toBe('none')
  })
})
