import { describe, expect, it } from 'vitest'
import { createInterruptGuard } from './interrupt.js'

describe('createInterruptGuard', () => {
  it('cancels a running turn on the first Ctrl+C and exits on the second', () => {
    const guard = createInterruptGuard()
    const signal = guard.beginTurn()
    expect(guard.interrupt()).toBe('cancel-turn')
    expect(signal.aborted).toBe(true)
    expect(guard.exitRequested).toBe(false)
    expect(guard.interrupt()).toBe('exit')
    expect(guard.exitRequested).toBe(true)
    expect(guard.exitSignal.aborted).toBe(true)
  })

  it('remembers a cancel across the end of the turn, so the next press exits', () => {
    const guard = createInterruptGuard()
    guard.beginTurn()
    guard.interrupt()
    guard.endTurn()
    expect(guard.interrupt()).toBe('exit')
  })

  it('hints, rather than exits, on the first press at a new prompt after a cancelled turn', () => {
    const guard = createInterruptGuard()
    guard.beginTurn()
    guard.interrupt()
    guard.endTurn()
    guard.beginPrompt()
    expect(guard.interrupt()).toBe('hint')
    expect(guard.exitRequested).toBe(false)
    expect(guard.interrupt()).toBe('exit')
  })

  it('only hints at an idle prompt, then exits', () => {
    const guard = createInterruptGuard()
    expect(guard.interrupt()).toBe('hint')
    expect(guard.exitRequested).toBe(false)
    expect(guard.interrupt()).toBe('exit')
  })

  it('forgets earlier presses when a new turn starts, and aborts a running turn on exit', () => {
    const guard = createInterruptGuard()
    guard.interrupt()
    const signal = guard.beginTurn()
    expect(signal.aborted).toBe(false)
    expect(guard.interrupt()).toBe('cancel-turn')
    guard.endTurn()
    const next = guard.beginTurn()
    expect(guard.interrupt()).toBe('cancel-turn')
    expect(next.aborted).toBe(true)
  })
})
