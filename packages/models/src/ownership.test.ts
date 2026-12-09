import type { LoadedModel } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createOwnership, EXPIRY_SLACK_MS, PENDING_LOAD_MS, type Ownership } from './ownership.js'

const T0 = 1_000_000
const KEEP = 300

interface Spec {
  readonly digest?: string
  readonly ctx?: number
  readonly expiresMs?: number
}

const loaded = (name: string, spec: Spec = {}): LoadedModel => ({
  name,
  digest: spec.digest ?? `d-${name}`,
  sizeBytes: 1,
  vramBytes: 1,
  contextLength: spec.ctx ?? 8192,
  expiresAt: new Date(spec.expiresMs ?? T0 + KEEP * 1000).toISOString(),
})

/** SIRUS plans, sends and streams a cold load of `name` at `T0`; returns the instance's owner. */
function sirusLoads(own: Ownership, name: string, at = T0): void {
  own.observe([], at)
  own.recordLoad(name, 8192, at)
  own.requestSent(name, [], at, KEEP)
  own.requestStreaming(name, [loaded(name, { expiresMs: at + KEEP * 1000 })], at + 1000)
  own.requestEnded(name, at + 2000)
}

describe('model ownership: the happy path', () => {
  it('owns a model once SIRUS has loaded it and the runtime shows that instance', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    expect(own.isOwned('big')).toBe(true)
    own.observe([loaded('big', { expiresMs: T0 + 2000 + KEEP * 1000 })], T0 + 3000)
    expect(own.ownedLoaded()).toEqual(['big'])
  })

  it('stays owned while SIRUS keeps refreshing it, and while a turn is running', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    own.requestSent('big', undefined, T0 + 100_000, KEEP)
    own.observe([loaded('big', { expiresMs: T0 + 100_000 + KEEP * 1000 })], T0 + 200_000)
    expect(own.isOwned('big')).toBe(true)
    own.requestEnded('big', T0 + 250_000)
    own.observe([loaded('big', { expiresMs: T0 + 250_000 + KEEP * 1000 })], T0 + 260_000)
    expect(own.isOwned('big')).toBe(true)
  })

  it('does not own a model that SIRUS only planned to load', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    expect(own.isOwned('big')).toBe(false)
    expect(own.phaseOf('big')).toBe('planned')
  })
})

describe('model ownership: never what was already there', () => {
  it('never owns a model already loaded when SIRUS first saw it', () => {
    const own = createOwnership()
    own.observe([loaded('theirs')], T0)
    own.recordLoad('theirs', 8192, T0 + 10)
    expect(own.phaseOf('theirs')).toBeUndefined()
    own.requestStreaming('theirs', [loaded('theirs')], T0 + 20)
    expect(own.isOwned('theirs')).toBe(false)
  })

  it('does not own a model another app loaded after SIRUS first looked', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.observe([loaded('theirs')], T0 + 5000)
    expect(own.isOwned('theirs')).toBe(false)
  })

  it('scenario A: ours expires, then another app reloads it: not owned', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    own.observe([], T0 + (KEEP + 10) * 1000)
    expect(own.isOwned('big')).toBe(false)
    own.observe([loaded('big', { expiresMs: T0 + 900_000 })], T0 + 600_000)
    expect(own.isOwned('big')).toBe(false)
  })

  it('scenario A, unseen expiry: a reload that refreshed the expiry past ours is not owned', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    own.observe([loaded('big', { expiresMs: T0 + 900_000 })], T0 + 600_000)
    expect(own.isOwned('big')).toBe(false)
  })

  it('scenario B: SIRUS load fails, another app loads it within the window: not owned', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.requestSent('big', [], T0, KEEP)
    own.requestEnded('big', T0 + 500)
    expect(own.phaseOf('big')).toBeUndefined()
    own.observe([loaded('big')], T0 + 60_000)
    own.requestStreaming('big', [loaded('big')], T0 + 60_001)
    expect(own.isOwned('big')).toBe(false)
  })

  it('scenario B, silent: a sent load that never streams is never owned even if the model appears', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.requestSent('big', [], T0, KEEP)
    own.observe([loaded('big')], T0 + 60_000)
    expect(own.isOwned('big')).toBe(false)
    own.observe([loaded('big')], T0 + PENDING_LOAD_MS + 1)
    expect(own.phaseOf('big')).toBeUndefined()
  })

  it('scenario C: another app loads it between the snapshot and the request: not owned', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.requestSent('big', [loaded('big')], T0 + 50, KEEP)
    expect(own.phaseOf('big')).toBeUndefined()
    own.requestStreaming('big', [loaded('big')], T0 + 100)
    expect(own.isOwned('big')).toBe(false)
  })

  it('scenario C, seen by a timer look before the request: not owned', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.observe([loaded('big')], T0 + 20)
    expect(own.phaseOf('big')).toBeUndefined()
  })

  it('fails closed when the snapshot before the request could not be read', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.requestSent('big', undefined, T0, KEEP)
    expect(own.phaseOf('big')).toBeUndefined()
  })

  it('refuses a stream whose instance is at another context than SIRUS asked for', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.requestSent('big', [], T0, KEEP)
    own.requestStreaming('big', [loaded('big', { ctx: 4096 })], T0 + 10)
    expect(own.isOwned('big')).toBe(false)
  })

  it('drops a pending load when the turn ends before it streamed', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.requestSent('big', [], T0, KEEP)
    own.requestEnded('big', T0 + 5)
    expect(own.phaseOf('big')).toBeUndefined()
  })

  it('drops a load that never gets sent after the window', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.observe([], T0 + PENDING_LOAD_MS + 1)
    expect(own.phaseOf('big')).toBeUndefined()
  })
})

describe('model ownership: each look must match the instance', () => {
  it('drops ownership when the digest changes', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    own.observe([loaded('big', { digest: 'other', expiresMs: T0 + 300_000 })], T0 + 10_000)
    expect(own.isOwned('big')).toBe(false)
  })

  it('drops ownership when the context changes', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    own.observe([loaded('big', { ctx: 16384, expiresMs: T0 + 300_000 })], T0 + 10_000)
    expect(own.isOwned('big')).toBe(false)
  })

  it('drops ownership when the expiry has passed even though the model is still listed', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    const stale = T0 + 400_000
    own.observe([loaded('big', { expiresMs: stale - 1000 })], stale)
    expect(own.isOwned('big')).toBe(false)
  })

  it('drops ownership when the expiry moves later than SIRUS could have set it', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    const past = T0 + 2000 + KEEP * 1000 + EXPIRY_SLACK_MS + 1
    own.observe([loaded('big', { expiresMs: past })], T0 + 100_000)
    expect(own.isOwned('big')).toBe(false)
  })

  it('drops ownership when the expiry moves earlier (someone shortened it)', () => {
    const own = createOwnership()
    sirusLoads(own, 'big')
    own.observe([loaded('big', { expiresMs: T0 + 60_000 })], T0 + 10_000)
    expect(own.isOwned('big')).toBe(false)
  })

  it('keeps a keep-forever load owned', () => {
    const own = createOwnership()
    own.observe([], T0)
    own.recordLoad('big', 8192, T0)
    own.requestSent('big', [], T0, -1)
    const forever = T0 + 9e12
    own.requestStreaming('big', [loaded('big', { expiresMs: forever })], T0 + 10)
    own.requestEnded('big', T0 + 20)
    own.observe([loaded('big', { expiresMs: forever })], T0 + 10_000_000)
    expect(own.isOwned('big')).toBe(true)
  })

  it('lists only owned models that are still loaded', () => {
    const own = createOwnership()
    sirusLoads(own, 'a')
    own.recordLoad('b', 8192, T0)
    own.observe([loaded('a', { expiresMs: T0 + 2000 + KEEP * 1000 })], T0 + 3000)
    expect(own.ownedLoaded()).toEqual(['a'])
    expect([...own.ownedNames()]).toEqual(['a'])
  })
})
