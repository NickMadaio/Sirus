// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/preact'
import { h } from 'preact'
import { useRef } from 'preact/hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { motionReduced, parallaxOffset, useParallax } from './use-parallax.js'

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
  it('follows the system preference', () => {
    expect(motionReduced({ matchMedia: () => ({ matches: true }) } as unknown as Window)).toBe(true)
    expect(motionReduced({ matchMedia: () => ({ matches: false }) } as unknown as Window)).toBe(
      false,
    )
    expect(motionReduced({} as Window)).toBe(false)
  })
})

function Probe() {
  const ref = useRef<HTMLDivElement>(null)
  useParallax(ref)
  return h('div', { ref, 'data-testid': 'probe' })
}

describe('useParallax', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('writes the offset on the body once per frame, and clears it on unmount', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const { unmount, getByTestId } = render(h(Probe, {}))
    const probe = getByTestId('probe')
    probe.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
    fireEvent.pointerMove(probe, { clientX: 100, clientY: 0 })
    fireEvent.pointerMove(probe, { clientX: 0, clientY: 0 })
    expect(frames).toHaveLength(1)
    frames[0]?.(0)
    expect(document.body.style.getPropertyValue('--px')).toBe('0.500')
    expect(document.body.style.getPropertyValue('--py')).toBe('-0.500')
    void act(() => {
      unmount()
    })
    expect(document.body.style.getPropertyValue('--px')).toBe('')
    fireEvent.pointerMove(probe, { clientX: 5, clientY: 5 })
    expect(frames).toHaveLength(1)
  })

  it('does nothing under reduced motion', () => {
    const raf = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia
    const { getByTestId } = render(h(Probe, {}))
    fireEvent.pointerMove(getByTestId('probe'), { clientX: 5, clientY: 5 })
    expect(raf).not.toHaveBeenCalled()
  })
})
