import type { LoadedModel, ModelInfo } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { DEFAULT_LOAD_MS_PER_GB, estimateColdLoadMs, LOAD_STARTUP_MS } from './load-estimate.js'
import { ASK_BEFORE_COLD_LOAD_MS, planLoad, type PlanLoadInput } from './plan-load.js'

const GB = 1e9
const roster: readonly ModelInfo[] = [
  { name: 'small', digest: 'd-small', sizeBytes: 4 * GB },
  { name: 'worker', digest: 'd-worker', sizeBytes: 7 * GB },
  { name: 'big', digest: 'd-big', sizeBytes: 18 * GB },
  { name: 'huge', digest: 'd-huge', sizeBytes: 40 * GB },
]

function loadedModel(name: string, gb: number, contextLength = 32768): LoadedModel {
  return {
    name,
    digest: `d-${name}`,
    sizeBytes: gb * GB,
    vramBytes: gb * GB,
    contextLength,
    expiresAt: '2027-01-01T00:00:00.000Z',
  }
}

function input(
  patch: Partial<PlanLoadInput> & { needGB?: number; budgetGB?: number; maxLoaded?: number },
): PlanLoadInput {
  const { needGB = 6, budgetGB = 36, maxLoaded, ...rest } = patch
  return {
    target: { name: 'small', numCtx: 32768 },
    loaded: [],
    roster,
    ownedBy: new Set(),
    memoryCheck: {
      budgetBytes: budgetGB * GB,
      neededBytes: needGB * GB,
      ...(maxLoaded === undefined ? {} : { maxLoadedModels: maxLoaded }),
    },
    ...rest,
  }
}

describe('estimateColdLoadMs', () => {
  it('is start-up plus size at the assumed speed', () => {
    expect(estimateColdLoadMs(0)).toBe(LOAD_STARTUP_MS)
    expect(estimateColdLoadMs(10 * GB)).toBe(LOAD_STARTUP_MS + 10 * DEFAULT_LOAD_MS_PER_GB)
  })

  it('uses a measured speed when given', () => {
    expect(estimateColdLoadMs(10 * GB, 500)).toBe(LOAD_STARTUP_MS + 5000)
  })
})

describe('planLoad', () => {
  const cases: readonly [string, PlanLoadInput, Record<string, unknown>][] = [
    [
      'already loaded at the same context',
      input({ loaded: [loadedModel('small', 4)] }),
      { action: 'use_loaded', reason: 'already_loaded', numCtx: 32768, wouldEvict: [] },
    ],
    [
      'loaded by another app at another context: reuse it, adopt its context',
      input({ loaded: [loadedModel('small', 4, 16384)] }),
      { action: 'use_loaded', reason: 'loaded_other_context', numCtx: 16384 },
    ],
    [
      'our own model at another context: reload it, evicting nothing else',
      input({ loaded: [loadedModel('small', 4, 16384)], ownedBy: new Set(['small']) }),
      { action: 'load', wouldEvict: [] },
    ],
    [
      'not installed',
      input({ target: { name: 'ghost', numCtx: 8192 } }),
      { action: 'refuse', reason: 'not_installed' },
    ],
    [
      'more than the runtime may ever use',
      input({ target: { name: 'huge', numCtx: 8192 }, needGB: 50 }),
      { action: 'refuse', reason: 'too_big' },
    ],
    [
      'small cold load into free space',
      input({}),
      { action: 'load', reason: 'free_slot', wouldEvict: [] },
    ],
    [
      'large cold load into free space asks first',
      input({ target: { name: 'big', numCtx: 32768 }, needGB: 22 }),
      { action: 'ask_user', reason: 'large_cold_load', wouldEvict: [], estimateMs: 20000 },
    ],
    [
      'no room, everything loaded is someone else’s: refuse',
      input({ loaded: [loadedModel('worker', 7), loadedModel('x', 25)], needGB: 6, budgetGB: 36 }),
      { action: 'refuse', reason: 'blocked_by_foreign', wouldEvict: [] },
    ],
    [
      'no room, our own model can go',
      input({
        loaded: [loadedModel('worker', 7), loadedModel('x', 25)],
        ownedBy: new Set(['x']),
        needGB: 6,
        budgetGB: 36,
      }),
      { action: 'load', reason: 'evicts_owned', wouldEvict: ['x'] },
    ],
    [
      'no room, our own could go but the other app’s model stays',
      input({
        loaded: [loadedModel('worker', 7), loadedModel('x', 25)],
        ownedBy: new Set(['worker']),
        needGB: 12,
      }),
      { action: 'refuse', reason: 'blocked_by_foreign' },
    ],
    [
      'evicts the fewest owned models, largest first',
      input({
        loaded: [loadedModel('a', 5), loadedModel('b', 15), loadedModel('c', 14)],
        ownedBy: new Set(['a', 'b', 'c']),
        needGB: 12,
        budgetGB: 36,
      }),
      { action: 'load', wouldEvict: ['b'] },
    ],
    [
      'evicts several owned models when one is not enough',
      input({
        loaded: [loadedModel('a', 10), loadedModel('b', 12), loadedModel('c', 12)],
        ownedBy: new Set(['a', 'b', 'c']),
        needGB: 20,
        budgetGB: 36,
      }),
      { action: 'load', wouldEvict: ['b', 'c'] },
    ],
    [
      'all slots taken by other apps: refuse even though memory is free',
      input({ loaded: [loadedModel('worker', 7), loadedModel('x', 5)], maxLoaded: 2 }),
      { action: 'refuse', reason: 'blocked_by_foreign' },
    ],
    [
      'slots full, one of ours goes',
      input({
        loaded: [loadedModel('worker', 7), loadedModel('x', 5)],
        ownedBy: new Set(['x']),
        maxLoaded: 2,
      }),
      { action: 'load', wouldEvict: ['x'] },
    ],
    [
      'a large load that evicts ours still asks, naming the eviction',
      input({
        target: { name: 'big', numCtx: 32768 },
        loaded: [loadedModel('x', 25)],
        ownedBy: new Set(['x']),
        needGB: 22,
        budgetGB: 36,
      }),
      { action: 'ask_user', wouldEvict: ['x'] },
    ],
  ]

  it.each(cases)('%s', (_label, given, expected) => {
    expect(planLoad(given)).toMatchObject(expected)
  })

  it('never lists a model SIRUS did not load in wouldEvict', () => {
    const owned = new Set(['x'])
    for (const gb of [1, 5, 9, 14, 20, 30]) {
      const out = planLoad(
        input({
          loaded: [loadedModel('worker', 7), loadedModel('x', 25)],
          ownedBy: owned,
          needGB: gb,
        }),
      )
      expect(out.wouldEvict.every((n) => owned.has(n))).toBe(true)
    }
  })

  it('uses a measured load speed for the estimate and the question threshold', () => {
    const slow = planLoad(
      input({
        target: { name: 'worker', numCtx: 32768 },
        memoryCheck: { budgetBytes: 36 * GB, neededBytes: 9 * GB, loadMsPerGB: 3000 },
      }),
    )
    expect(slow.estimateMs).toBe(23000)
    expect(slow.action).toBe('ask_user')
    const fast = planLoad(
      input({
        target: { name: 'big', numCtx: 32768 },
        memoryCheck: { budgetBytes: 36 * GB, neededBytes: 20 * GB, loadMsPerGB: 100 },
      }),
    )
    expect(fast.action).toBe('load')
    expect(fast.estimateMs).toBeLessThan(ASK_BEFORE_COLD_LOAD_MS)
  })

  it('says what blocks a refusal', () => {
    const out = planLoad(input({ loaded: [loadedModel('x', 35)], needGB: 6 }))
    expect(out.message).toContain('x')
    const none = planLoad(
      input({ loaded: [loadedModel('a', 5), loadedModel('b', 5)], maxLoaded: 2 }),
    )
    expect(none.message).toContain('a, b')
  })
})
