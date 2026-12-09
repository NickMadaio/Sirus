import { describe, expect, it } from 'vitest'
import { fullTurn } from '../testing/events.js'
import { replayTurn } from './reduce-turn.js'
import {
  CHIP_LABEL,
  chipFor,
  formatBytes,
  formatContext,
  formatDuration,
  formatTokens,
  sessionRunning,
  latestNotes,
  needsYou,
  planProgress,
  relativeTime,
} from './selectors.js'

describe('planProgress', () => {
  it('reports the step in progress', () => {
    const view = replayTurn(fullTurn().slice(0, 14))
    expect(view && planProgress(view)).toMatchObject({
      total: 2,
      done: 1,
      current: 2,
      currentTitle: 'Second',
      finished: false,
    })
  })

  it('falls back to the next unfinished step, then to finished', () => {
    const early = replayTurn(fullTurn().slice(0, 3))
    expect(early && planProgress(early)).toMatchObject({
      done: 0,
      current: 1,
      currentTitle: 'First',
    })
    const done = replayTurn(fullTurn())
    expect(done && planProgress(done)).toMatchObject({ done: 2, current: 2, finished: true })
  })

  it('is null without a plan', () => {
    const view = replayTurn(fullTurn().slice(0, 1))
    expect(view && planProgress(view)).toBeNull()
  })
})

describe('latestNotes', () => {
  it('returns the newest lines, oldest first', () => {
    const view = replayTurn(fullTurn())
    expect(view && latestNotes(view, 2)).toEqual(['Looking around'])
  })
})

describe('chips', () => {
  it('maps every session state', () => {
    expect(chipFor('working')).toBe('working')
    expect(chipFor('paused')).toBe('working')
    expect(chipFor('waiting_input')).toBe('needs-you')
    expect(chipFor('waiting_approval')).toBe('needs-you')
    expect(chipFor('done')).toBe('done')
    expect(chipFor('failed')).toBe('failed')
    expect(chipFor('cancelled')).toBe('stopped')
    expect(chipFor('idle')).toBeNull()
    expect(needsYou('waiting_approval')).toBe(true)
    expect(needsYou('done')).toBe(false)
    expect(CHIP_LABEL['needs-you']).toBe('needs you')
  })
})

describe('formatting', () => {
  it('formats durations', () => {
    expect(formatDuration(240)).toBe('240 ms')
    expect(formatDuration(1180)).toBe('1.2 s')
    expect(formatDuration(41_800)).toBe('42 s')
    expect(formatDuration(125_000)).toBe('2 m 5 s')
  })

  it('formats tokens, sizes and context', () => {
    expect(formatTokens(850)).toBe('850')
    expect(formatTokens(20_710)).toBe('20.7k')
    expect(formatBytes(2 * 1024 ** 3)).toBe('2.0 GB')
    expect(formatBytes(300 * 1024 ** 2)).toBe('300 MB')
    expect(formatContext(65_536)).toBe('64k ctx')
    expect(formatContext(512)).toBe('512 ctx')
  })

  it('formats relative times', () => {
    const now = Date.parse('2026-12-09T12:00:00.000Z')
    expect(relativeTime('2026-12-09T11:59:40.000Z', now)).toBe('now')
    expect(relativeTime('2026-12-09T11:30:00.000Z', now)).toBe('30 m')
    expect(relativeTime('2026-12-09T09:00:00.000Z', now)).toBe('3 h')
    expect(relativeTime('2026-12-06T12:00:00.000Z', now)).toBe('3 d')
    expect(relativeTime('garbage', now)).toBe('now')
  })

  it('knows which states have a turn in flight', () => {
    expect(
      (['working', 'paused', 'waiting_input', 'waiting_approval'] as const).map(sessionRunning),
    ).toEqual([true, true, true, true])
    expect((['idle', 'done', 'failed', 'cancelled'] as const).some(sessionRunning)).toBe(false)
  })
})
