import { describe, expect, it } from 'vitest'
import { DRAG_THRESHOLD, IDLE, dragStep, type DragInput, type DragState } from './drag-step.js'

function run(inputs: readonly DragInput[], threshold?: number) {
  return inputs.reduce<{ state: DragState; effects: string[] }>(
    (acc, input) => {
      const result = dragStep(acc.state, input, threshold)
      return { state: result.state, effects: [...acc.effects, result.effect] }
    },
    { state: IDLE, effects: [] },
  )
}

describe('dragStep', () => {
  it('a press and release without movement is a click', () => {
    expect(run([{ type: 'down', x: 10, y: 10 }, { type: 'up' }]).effects).toEqual(['none', 'click'])
  })

  it('small jitter under the threshold still clicks', () => {
    const { effects } = run([
      { type: 'down', x: 10, y: 10 },
      { type: 'move', x: 12, y: 11 },
      { type: 'move', x: 10 + DRAG_THRESHOLD - 2, y: 10 },
      { type: 'up' },
    ])
    expect(effects).toEqual(['none', 'none', 'none', 'click'])
  })

  it('moving past the threshold starts exactly one drag, and release is not a click', () => {
    const { effects, state } = run([
      { type: 'down', x: 0, y: 0 },
      { type: 'move', x: 3, y: 4 },
      { type: 'move', x: 30, y: 40 },
      { type: 'move', x: 60, y: 80 },
      { type: 'up' },
    ])
    expect(effects).toEqual(['none', 'start-drag', 'none', 'none', 'end-drag'])
    expect(state).toEqual(IDLE)
  })

  it('measures distance in both axes', () => {
    expect(
      run([
        { type: 'down', x: 0, y: 0 },
        { type: 'move', x: 3, y: 4 },
      ]).effects[1],
    ).toBe('start-drag')
    expect(
      run(
        [
          { type: 'down', x: 0, y: 0 },
          { type: 'move', x: 0, y: 5 },
        ],
        6,
      ).effects[1],
    ).toBe('none')
  })

  it('ignores moves with no press, stray releases, and cancels', () => {
    expect(run([{ type: 'move', x: 99, y: 99 }, { type: 'up' }]).effects).toEqual(['none', 'none'])
    const cancelled = run([{ type: 'down', x: 0, y: 0 }, { type: 'cancel' }, { type: 'up' }])
    expect(cancelled.effects).toEqual(['none', 'none', 'none'])
    expect(cancelled.state).toEqual(IDLE)
  })

  it('a new press after a drag starts fresh', () => {
    const { effects } = run([
      { type: 'down', x: 0, y: 0 },
      { type: 'move', x: 50, y: 0 },
      { type: 'up' },
      { type: 'down', x: 5, y: 5 },
      { type: 'up' },
    ])
    expect(effects.slice(-2)).toEqual(['none', 'click'])
  })
})
