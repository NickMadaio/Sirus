// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { motionReduced, parallaxOffset } from './use-parallax.js'

const box = { left: 100, top: 50, width: 400, height: 200 }

describe('parallaxOffset', () => {
  it('is 0 in the middle and +-0.5 at the edges', () => {
    expect(parallaxOffset(300, 150, box)).toEqual({ px: 0, py: 0 })
    expect(parallaxOffset(500, 250, box)).toEqual({ px: 0.5, py: 0.5 })
    expect(parallaxOffset(100, 50, box)).toEqual({ px: -0.5, py: -0.5 })
  })
  it('stays within the range when the pointer is outside the box', () => {
    expect(parallaxOffset(2000, -900, box)).toEqual({ px: 0.5, py: -0.5 })
  })
  it('ignores an empty box', () => {
    expect(parallaxOffset(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({
      px: 0,
      py: 0,
    })
  })
})

describe('motionReduced', () => {
  it('follows the Motion setting on the root', () => {
    expect(motionReduced()).toBe(false)
    document.documentElement.setAttribute('data-reduce-motion', '')
    expect(motionReduced()).toBe(true)
    document.documentElement.removeAttribute('data-reduce-motion')
  })
})
