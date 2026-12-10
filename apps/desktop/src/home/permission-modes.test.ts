import { PERMISSION_MODES } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import {
  ALWAYS_PROTECTED,
  MODES,
  effectiveMode,
  modeAfterPlan,
  modeInfo,
  nextMode,
  offeredModes,
} from './permission-modes.js'

describe('MODES', () => {
  it('describes every mode once, in order of how much they ask', () => {
    expect(MODES.map((mode) => mode.id)).toEqual([...PERMISSION_MODES])
    for (const mode of MODES) {
      expect(mode.label).not.toBe('')
      expect(mode.blurb).not.toBe('')
    }
  })

  it('uses the plain labels and the quiet warning words for auto', () => {
    expect(MODES.map((mode) => mode.label)).toEqual([
      'Ask every time',
      'Ask for changes',
      'Auto-accept edits',
      'Plan only',
      "Don't ask",
    ])
    expect(modeInfo('auto').blurb).toBe(
      'Runs everything without asking, except passwords, your keychain and outside the project folder. In apps, only payment buttons it can recognise ask.',
    )
  })
})

describe('nextMode', () => {
  it('cycles smart, edits, plan, auto, ask, smart', () => {
    const seen = ['smart' as const]
    for (let i = 0; i < 5; i += 1) seen.push(nextMode(seen.at(-1) ?? 'smart') as 'smart')
    expect(seen).toEqual(['smart', 'edits', 'plan', 'auto', 'ask', 'smart'])
  })
})

describe('effectiveMode', () => {
  it('prefers the chat, then the default, then smart', () => {
    expect(effectiveMode('plan', 'auto')).toBe('plan')
    expect(effectiveMode(undefined, 'auto')).toBe('auto')
    expect(effectiveMode(undefined, undefined)).toBe('smart')
  })
})

describe('modeAfterPlan', () => {
  it('goes back to edits when the chat came from edits, else to the default', () => {
    expect(modeAfterPlan('edits', 'smart')).toBe('edits')
    expect(modeAfterPlan('auto', 'smart')).toBe('smart')
    expect(modeAfterPlan(undefined, 'ask')).toBe('ask')
    expect(modeAfterPlan(undefined, undefined)).toBe('smart')
  })

  it('never lands back in plan', () => {
    expect(modeAfterPlan('plan', 'plan')).toBe('smart')
  })
})

describe('offeredModes', () => {
  it('offers edits and auto only when they would have run the call, not the current one', () => {
    expect(offeredModes(['smart', 'edits', 'auto'], 'smart')).toEqual(['edits', 'auto'])
    expect(offeredModes(['edits', 'auto'], 'edits')).toEqual(['auto'])
    expect(offeredModes(['auto'], 'smart')).toEqual(['auto'])
    expect(offeredModes(undefined, 'smart')).toEqual([])
    expect(offeredModes([], 'smart')).toEqual([])
  })
})

describe('ALWAYS_PROTECTED', () => {
  it('lists the rules no mode lifts', () => {
    expect(ALWAYS_PROTECTED.length).toBeGreaterThanOrEqual(4)
  })
})
