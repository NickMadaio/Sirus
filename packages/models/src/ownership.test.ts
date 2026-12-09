import type { LoadedModel } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createOwnership, PENDING_LOAD_MS } from './ownership.js'

const loaded = (name: string): LoadedModel => ({
  name,
  digest: `d-${name}`,
  sizeBytes: 1,
  vramBytes: 1,
  contextLength: 8192,
  expiresAt: '2026-12-09T13:00:00.000Z',
})

const T0 = 1_000_000

describe('model ownership', () => {
  it('owns a model SIRUS cold-loaded, once the runtime shows it', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', T0)
    expect(own.ownedLoaded()).toEqual([])
    own.observe([loaded('big')], T0 + 1000)
    expect(own.isOwned('big')).toBe(true)
    expect(own.ownedLoaded()).toEqual(['big'])
  })

  it('never owns a model that was already loaded when SIRUS first saw it', () => {
    const own = createOwnership()
    own.observe([loaded('theirs')], T0)
    own.recordLoad('theirs', T0 + 10)
    own.observe([loaded('theirs')], T0 + 20)
    expect(own.isOwned('theirs')).toBe(false)
    expect(own.ownedLoaded()).toEqual([])
  })

  it('does not own a model another app loaded after SIRUS first looked', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.observe([loaded('theirs')], T0 + 5000)
    expect(own.isOwned('theirs')).toBe(false)
  })

  it('forgets a confirmed model once it leaves, so another app loading it later is not mistaken for SIRUS', () => {
    const own = createOwnership()
    own.recordLoad('big', T0)
    own.observe([loaded('big')], T0 + 1000)
    own.observe([], T0 + 2000)
    expect(own.isOwned('big')).toBe(false)
    own.observe([loaded('big')], T0 + 3000)
    expect(own.isOwned('big')).toBe(false)
  })

  it('keeps a load that has not shown up yet, then drops it if it never does', () => {
    const own = createOwnership()
    own.recordLoad('slow', T0)
    own.observe([], T0 + 1000)
    expect(own.isOwned('slow')).toBe(true)
    own.observe([], T0 + PENDING_LOAD_MS + 1)
    expect(own.isOwned('slow')).toBe(false)
  })

  it('lets SIRUS own a model again after a foreign copy was unloaded', () => {
    const own = createOwnership()
    own.observe([loaded('m')], T0)
    own.observe([], T0 + 100)
    own.recordLoad('m', T0 + 200)
    own.observe([loaded('m')], T0 + 300)
    expect(own.isOwned('m')).toBe(true)
  })

  it('lists only owned models that are still loaded', () => {
    const own = createOwnership()
    own.recordLoad('a', T0)
    own.recordLoad('b', T0)
    own.observe([loaded('a'), loaded('b'), loaded('c')], T0 + 10)
    own.observe([loaded('a'), loaded('c')], T0 + 20)
    expect(own.ownedLoaded()).toEqual(['a'])
  })
})
