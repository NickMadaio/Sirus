import { PERMISSION_MODES, type PermissionMode, type PolicyDecision } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { applyMode, CALL_CATEGORIES, modesThatRun, type CallCategory } from './apply.js'

const RUN: PolicyDecision = { action: 'run', reason: 'ok' }
const ASK: PolicyDecision = { action: 'ask', reason: 'needs a look', lines: ['Does a thing'] }
const BLOCK: PolicyDecision = { action: 'block', reason: 'never' }

type Cell = 'run' | 'ask' | 'block'

/** What each mode does to a gate `ask`, per category, when nothing is guarded. */
const ON_ASK: Readonly<Record<CallCategory, Readonly<Record<PermissionMode, Cell>>>> = {
  read: { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'ask', auto: 'ask' },
  'computer-read': { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'ask', auto: 'ask' },
  harmless: { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'ask', auto: 'ask' },
  'file-change': { ask: 'ask', smart: 'ask', edits: 'run', plan: 'block', auto: 'run' },
  shell: { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'block', auto: 'run' },
  'browser-send': { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'block', auto: 'run' },
  computer: { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'block', auto: 'run' },
  'memory-add': { ask: 'ask', smart: 'ask', edits: 'run', plan: 'block', auto: 'run' },
  'memory-edit': { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'block', auto: 'run' },
  other: { ask: 'ask', smart: 'ask', edits: 'ask', plan: 'block', auto: 'run' },
}

/** What each mode does to a gate `run`. */
const ON_RUN: Readonly<Record<CallCategory, Readonly<Record<PermissionMode, Cell>>>> = {
  read: { ask: 'ask', smart: 'run', edits: 'run', plan: 'run', auto: 'run' },
  'computer-read': { ask: 'ask', smart: 'run', edits: 'run', plan: 'run', auto: 'run' },
  harmless: { ask: 'run', smart: 'run', edits: 'run', plan: 'run', auto: 'run' },
  'file-change': { ask: 'ask', smart: 'run', edits: 'run', plan: 'block', auto: 'run' },
  shell: { ask: 'ask', smart: 'run', edits: 'run', plan: 'block', auto: 'run' },
  // A click on a plain link is the gate's `run`; only a send is the gate's `ask`.
  'browser-send': { ask: 'ask', smart: 'run', edits: 'run', plan: 'run', auto: 'run' },
  computer: { ask: 'ask', smart: 'run', edits: 'run', plan: 'block', auto: 'run' },
  'memory-add': { ask: 'ask', smart: 'run', edits: 'run', plan: 'block', auto: 'run' },
  'memory-edit': { ask: 'ask', smart: 'run', edits: 'run', plan: 'block', auto: 'run' },
  other: { ask: 'ask', smart: 'run', edits: 'run', plan: 'block', auto: 'run' },
}

describe('applyMode, a gate ask', () => {
  for (const category of CALL_CATEGORIES) {
    for (const mode of PERMISSION_MODES) {
      it(`${mode} / ${category}: ${ON_ASK[category][mode]}`, () => {
        expect(applyMode(mode, category, false, ASK).action).toBe(ON_ASK[category][mode])
      })
    }
  }
})

describe('applyMode, a gate run', () => {
  for (const category of CALL_CATEGORIES) {
    for (const mode of PERMISSION_MODES) {
      it(`${mode} / ${category}: ${ON_RUN[category][mode]}`, () => {
        expect(applyMode(mode, category, false, RUN).action).toBe(ON_RUN[category][mode])
      })
    }
  }
})

describe('the invariant: a mode never lifts a block', () => {
  for (const category of CALL_CATEGORIES) {
    for (const mode of PERMISSION_MODES) {
      for (const guarded of [false, true]) {
        it(`${mode} / ${category} / guarded=${String(guarded)}`, () => {
          expect(applyMode(mode, category, guarded, BLOCK)).toEqual(BLOCK)
        })
      }
    }
  }
})

describe('guarded calls', () => {
  it('stay asks in edits and auto, whatever the category', () => {
    for (const category of CALL_CATEGORIES) {
      for (const mode of ['edits', 'auto'] as const) {
        if (ON_ASK[category][mode] !== 'run') continue
        expect(applyMode(mode, category, true, ASK).action).toBe('ask')
      }
    }
  })

  it('are still blocked in plan when they change things', () => {
    expect(applyMode('plan', 'file-change', true, ASK).action).toBe('block')
  })

  it('are still asked about in ask mode', () => {
    expect(applyMode('ask', 'shell', true, RUN).action).toBe('ask')
  })
})

describe('explanations', () => {
  it('a mode that blocks says so and keeps the card lines', () => {
    const decision = applyMode('plan', 'shell', false, ASK)
    expect(decision.reason).toMatch(/plan/i)
    expect(decision.lines).toEqual(['Does a thing'])
  })

  it('a decision left alone is the same object', () => {
    expect(applyMode('smart', 'shell', false, ASK)).toBe(ASK)
  })

  it('asking about a run says why', () => {
    expect(applyMode('ask', 'read', false, RUN).reason).toMatch(/every time/i)
  })
})

describe('modesThatRun', () => {
  it('lists the modes that would run an asked call', () => {
    expect(modesThatRun('file-change', false, ASK)).toEqual(['edits', 'auto'])
    expect(modesThatRun('shell', false, ASK)).toEqual(['auto'])
    expect(modesThatRun('shell', true, ASK)).toEqual([])
    expect(modesThatRun('read', false, ASK)).toEqual([])
  })

  it('lists smart for a call the gate would run', () => {
    expect(modesThatRun('shell', false, RUN)).toEqual(['smart', 'edits', 'auto'])
  })

  it('is empty for a block', () => {
    expect(modesThatRun('file-change', false, BLOCK)).toEqual([])
  })
})
