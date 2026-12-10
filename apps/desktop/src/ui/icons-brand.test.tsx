// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/preact'
import { h } from 'preact'
import { afterEach, describe, expect, it } from 'vitest'
import { GeneralIcon, SparkleIcon } from './icons.js'
import { BinaryMark, Belt, StarLit, StarOutline } from './icons-brand.js'

afterEach(cleanup)

describe('BinaryMark', () => {
  it('draws the star, the orbit arc and the gold companion at full size', () => {
    const { container } = render(h(BinaryMark, { size: 24 }))
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(svg?.getAttribute('width')).toBe('24')
    expect(svg?.querySelectorAll('path')).toHaveLength(2)
    expect(container.querySelector('.binary-dwarf')?.getAttribute('fill')).toBe('#FFC86B')
  })

  it('drops the orbit arc and enlarges the dot at small sizes', () => {
    const { container } = render(h(BinaryMark, { size: 16 }))
    expect(container.querySelectorAll('path')).toHaveLength(1)
    expect(Number(container.querySelector('.binary-dwarf')?.getAttribute('r'))).toBeGreaterThan(2)
  })

  it('dims the companion when unlit and takes an extra class', () => {
    const { container } = render(h(BinaryMark, { lit: false, class: 'x' }))
    expect(container.querySelector('svg')?.getAttribute('class')).toBe('binary-mark x')
    expect(Number(container.querySelector('.binary-dwarf')?.getAttribute('opacity'))).toBeLessThan(
      1,
    )
  })
})

describe('star and belt icons', () => {
  it('outlines or fills the same four-point star', () => {
    const outline = render(h(StarOutline, { size: 16 })).container.querySelector('path')
    const lit = render(h(StarLit, { size: 16 })).container.querySelector('path')
    expect(outline?.getAttribute('d')).toBe(lit?.getAttribute('d'))
    expect(outline?.getAttribute('fill')).toBeNull()
    expect(lit?.getAttribute('fill')).toBe('currentColor')
  })

  it('draws the belt as three dots', () => {
    const { container } = render(h(Belt, { size: 24 }))
    expect(container.querySelectorAll('circle')).toHaveLength(3)
    expect(container.querySelector('svg')?.getAttribute('height')).toBe('12')
  })

  it('keeps the four-point star unique to the brand', () => {
    const star = render(h(StarLit, { size: 16 }))
      .container.querySelector('path')
      ?.getAttribute('d')
    for (const Icon of [GeneralIcon, SparkleIcon]) {
      const d = render(h(Icon, { size: 16 }))
        .container.querySelector('path')
        ?.getAttribute('d')
      expect(d).not.toBe(star)
    }
  })
})
