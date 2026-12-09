import { describe, expect, it } from 'vitest'
import { MODEL, fullTurn, stamp } from '../testing/events.js'
import { applyToThread, latestTurn, replayThread } from './thread.js'
import { replayTurn } from './reduce-turn.js'

describe('thread', () => {
  it('groups events into turns, oldest first', () => {
    const thread = replayThread([...fullTurn('turn_1'), ...fullTurn('turn_2')])
    expect(thread.map((turn) => turn.turnId)).toEqual(['turn_1', 'turn_2'])
    expect(latestTurn(thread)?.turnId).toBe('turn_2')
    expect(thread[0]).toEqual(replayTurn(fullTurn('turn_1')))
  })

  it('ignores sub-turn events and orphans', () => {
    const sub = stamp(
      'sub',
      [{ type: 'turn.started', mode: 'chat', model: MODEL, text: 'x' }],
      'turn_1',
    )
    expect(replayThread(sub)).toEqual([])
    const orphan = stamp('x', [{ type: 'progress.note', text: 'n' }])
    expect(replayThread(orphan)).toEqual([])
  })

  it('applies a live event to the right turn without touching the others', () => {
    const base = replayThread([
      ...fullTurn('turn_1').slice(0, 3),
      ...fullTurn('turn_2').slice(0, 1),
    ])
    const extra = stamp('turn_1', [
      ...Array<never>(3).fill({ type: 'progress.note', text: 'pad' } as never),
      { type: 'progress.note', text: 'later' },
    ]).at(-1)
    const next = extra ? applyToThread(base, extra) : base
    expect(next[1]).toBe(base[1])
    expect(next[0]?.timeline).toHaveLength(1)
  })

  it('latestTurn handles empty and missing threads', () => {
    expect(latestTurn(undefined)).toBeNull()
    expect(latestTurn([])).toBeNull()
  })
})
