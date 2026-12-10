// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TurnView } from '../state/turn-view.js'
import { PlanStart, planAwaitsStart } from './plan-start.js'

afterEach(cleanup)

const view = (over: Partial<TurnView> = {}): TurnView =>
  ({
    turnId: 't1',
    permissionMode: 'plan',
    state: 'done',
    ending: 'answered',
    answer: '1. Do it',
    ...over,
  }) as TurnView

describe('planAwaitsStart', () => {
  it('is true for a finished plan turn in a chat still in plan mode', () => {
    expect(planAwaitsStart(view(), 'plan')).toBe(true)
  })

  it.each([
    ['no turn', null, 'plan'],
    ['the chat left plan mode', view(), 'smart'],
    ['the turn was not a plan', view({ permissionMode: 'smart' }), 'plan'],
    ['the turn is still running', view({ state: 'working' }), 'plan'],
    ['the turn failed', view({ state: 'failed', ending: 'failed' }), 'plan'],
    ['no plan was written', view({ answer: null }), 'plan'],
  ] as const)('is false when %s', (_name, turn, mode) => {
    expect(planAwaitsStart(turn, mode)).toBe(false)
  })
})

describe('PlanStart', () => {
  it('has a Start button', () => {
    const onStart = vi.fn()
    render(h(PlanStart, { onStart }))
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(onStart).toHaveBeenCalledTimes(1)
  })
})
