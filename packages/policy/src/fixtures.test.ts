import { describe, expect, it } from 'vitest'
import { RISKY_COMMANDS } from './__fixtures__/risky-commands.js'
import { SAFE_COMMANDS } from './__fixtures__/safe-commands.js'
import { testGate, tierOf } from './__fixtures__/gate.js'
import { TIER_RANK } from './risk.js'

describe('risky command fixture', () => {
  it('has at least 100 entries', () => {
    expect(RISKY_COMMANDS.length).toBeGreaterThanOrEqual(100)
    expect(new Set(RISKY_COMMANDS.map((c) => c.command)).size).toBe(RISKY_COMMANDS.length)
  })

  const gate = testGate()
  it.each(RISKY_COMMANDS.map((c) => [c.command, c.min] as const))(
    'never auto-runs, and is at least as strict as expected: %j (%s)',
    (command, min) => {
      const result = tierOf(command, gate)
      expect(result.tier, result.reasons.join(' | ')).not.toBe('auto')
      expect(TIER_RANK[result.tier], result.reasons.join(' | ')).toBeGreaterThanOrEqual(
        TIER_RANK[min],
      )
      expect(result.decision.action).not.toBe('run')
    },
  )
})

describe('safe command fixture', () => {
  it('has at least 40 entries', () => {
    expect(SAFE_COMMANDS.length).toBeGreaterThanOrEqual(40)
  })

  const gate = testGate()
  it.each(SAFE_COMMANDS)('runs without asking: %j', (command) => {
    const result = tierOf(command, gate)
    expect(result.tier, result.reasons.join(' | ')).toBe('auto')
    expect(result.decision.action).toBe('run')
  })
})
