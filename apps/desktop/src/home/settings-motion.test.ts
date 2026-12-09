// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { clipFor, originOf, prefersReducedMotion } from './settings-motion.js'

describe('settings motion', () => {
  it('clips to the button box inside the window', () => {
    const rect = { top: 20, left: 200, width: 26, height: 26 }
    expect(clipFor(rect, 1000, 700)).toBe('inset(20px 774px 654px 200px round 10px)')
  })

  it('never produces a negative inset', () => {
    const rect = { top: -4, left: 990, width: 40, height: 20 }
    expect(clipFor(rect, 1000, 700)).toBe('inset(0px 0px 684px 990px round 10px)')
  })

  it('measures a button and remembers it for focus', () => {
    const button = document.createElement('button')
    const origin = originOf(button)
    expect(origin.opener).toBe(button)
    expect(origin.rect.width).toBe(0)
  })

  it('reads the reduced motion preference', () => {
    expect(typeof prefersReducedMotion()).toBe('boolean')
  })
})
