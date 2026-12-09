import type { LoadedModel } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { DEFAULT_KEEP_ALIVE_SECONDS, keepAliveFor } from './keep-alive.js'

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const DAY = 86_400_000

function loaded(name: string, expiresMs: number): LoadedModel {
  return {
    name,
    digest: `d-${name}`,
    sizeBytes: 1,
    vramBytes: 1,
    contextLength: 8192,
    expiresAt: new Date(expiresMs).toISOString(),
  }
}

describe('keepAliveFor', () => {
  it('uses the configured value for a model SIRUS loads itself', () => {
    expect(keepAliveFor({ loaded: [], model: 'm', now: NOW, configuredSeconds: 900 })).toBe(900)
  })

  it('ignores other loaded models', () => {
    const others = [loaded('other', NOW + DAY)]
    expect(keepAliveFor({ loaded: others, model: 'm', now: NOW, configuredSeconds: 900 })).toBe(900)
  })

  it('defaults to 30 minutes', () => {
    expect(DEFAULT_KEEP_ALIVE_SECONDS).toBe(1800)
  })

  it.each([
    ['remaining plus margin beats a short configured value', 4 * 3600_000, 1800, 4 * 3600 + 60],
    ['configured beats a nearly expired model', 20_000, 1800, 1800],
    ['rounds the remaining seconds up', 3_600_500, 600, 3601 + 60],
    ['already expired falls back to configured', -5_000, 600, 600],
    ['exactly at the crossover', (1800 - 60) * 1000, 1800, 1800],
    ['just over the crossover', (1800 - 60) * 1000 + 1, 1800, 1801],
  ])('%s', (_label, remainingMs, configured, expected) => {
    const result = keepAliveFor({
      loaded: [loaded('m', NOW + remainingMs)],
      model: 'm',
      now: NOW,
      configuredSeconds: configured,
    })
    expect(result).toBe(expected)
  })

  it('treats an expiry more than a year away as forever', () => {
    const far = loaded('m', NOW + 400 * DAY)
    expect(keepAliveFor({ loaded: [far], model: 'm', now: NOW, configuredSeconds: 600 })).toBe(-1)
  })

  it('keeps a model that is loaded just under a year as a number of seconds', () => {
    const result = keepAliveFor({
      loaded: [loaded('m', NOW + 300 * DAY)],
      model: 'm',
      now: NOW,
      configuredSeconds: 600,
    })
    expect(result).toBe(300 * 86_400 + 60)
  })

  it('stays forever when configured forever', () => {
    const result = keepAliveFor({
      loaded: [loaded('m', NOW + 1000)],
      model: 'm',
      now: NOW,
      configuredSeconds: -1,
    })
    expect(result).toBe(-1)
  })

  it('never returns 0, even for a zero configured value', () => {
    expect(keepAliveFor({ loaded: [], model: 'm', now: NOW, configuredSeconds: 0 })).toBe(
      DEFAULT_KEEP_ALIVE_SECONDS,
    )
  })

  it('falls back to configured when the expiry is unreadable', () => {
    const bad: LoadedModel = { ...loaded('m', NOW), expiresAt: 'soon' }
    expect(keepAliveFor({ loaded: [bad], model: 'm', now: NOW, configuredSeconds: 600 })).toBe(600)
  })
})
