import type { TurnEventOf } from '@sirus/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { frameScheduler, mergeDeltas } from './frame-batch.js'

type Delta = TurnEventOf<'answer.delta'>

const delta = (seq: number, text: string, reset?: true): Delta => ({
  turnId: 't',
  seq,
  ts: `2026-12-09T10:00:0${String(seq)}.000Z`,
  type: 'answer.delta',
  text,
  ...(reset === undefined ? {} : { reset }),
})

describe('mergeDeltas', () => {
  it('joins the text and keeps the later position', () => {
    expect(mergeDeltas(delta(1, 'He'), delta(2, 'llo'))).toEqual(delta(2, 'Hello'))
  })

  it('keeps a restart on the first piece', () => {
    expect(mergeDeltas(delta(1, 'He', true), delta(2, 'llo'))).toEqual(delta(2, 'Hello', true))
  })

  it('drops what came before a restart', () => {
    expect(mergeDeltas(delta(1, 'old'), delta(2, 'new', true))).toEqual(delta(2, 'new', true))
  })

  it('does not change what it was given', () => {
    const first = delta(1, 'a')
    mergeDeltas(first, delta(2, 'b'))
    expect(first).toEqual(delta(1, 'a'))
  })
})

describe('frameScheduler', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('uses the animation frame when there is one, and can cancel it', () => {
    const run = vi.fn()
    const request = vi.fn((callback: () => void) => {
      callback()
      return 7
    })
    const cancel = vi.fn()
    vi.stubGlobal('requestAnimationFrame', request)
    vi.stubGlobal('cancelAnimationFrame', cancel)
    frameScheduler(run)()
    expect(run).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledWith(7)
  })

  it('falls back to a short timer without one', () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', undefined)
    const run = vi.fn()
    frameScheduler(run)
    vi.advanceTimersByTime(20)
    expect(run).toHaveBeenCalledOnce()
    const cancelled = vi.fn()
    frameScheduler(cancelled)()
    vi.advanceTimersByTime(20)
    expect(cancelled).not.toHaveBeenCalled()
  })
})
