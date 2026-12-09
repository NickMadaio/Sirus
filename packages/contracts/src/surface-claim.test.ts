import { describe, expect, it } from 'vitest'
import { SurfaceClaimSchema } from './surface-claim.js'

const claim = {
  format: 'sirus-surface-claim',
  version: 1,
  surface: 'chatbar',
  owner: 'Companion',
  pid: 4242,
  heartbeatAt: '2026-12-09T10:00:00.000Z',
}

describe('SurfaceClaimSchema', () => {
  it('accepts a claim on the chat bar', () => {
    expect(SurfaceClaimSchema.parse(claim)).toEqual(claim)
  })

  it('rejects another surface, format or version', () => {
    for (const bad of [{ surface: 'home' }, { format: 'x' }, { version: 2 }]) {
      expect(SurfaceClaimSchema.safeParse({ ...claim, ...bad }).success).toBe(false)
    }
  })

  it('rejects a blank owner, a bad pid and a bad timestamp', () => {
    for (const bad of [{ owner: '' }, { pid: 0 }, { pid: 1.5 }, { heartbeatAt: 'soon' }]) {
      expect(SurfaceClaimSchema.safeParse({ ...claim, ...bad }).success).toBe(false)
    }
  })

  it('rejects unknown keys', () => {
    expect(SurfaceClaimSchema.safeParse({ ...claim, extra: 1 }).success).toBe(false)
  })
})
