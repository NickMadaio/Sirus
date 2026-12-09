import { describe, expect, it } from 'vitest'
import { fitTextarea } from './autogrow.js'

const opts = { lineHeight: 24, maxLines: 4 }

describe('fitTextarea', () => {
  it('fits one line to one line and does not scroll', () => {
    expect(fitTextarea(24, opts)).toEqual({ height: 24, scrolls: false })
  })

  it('grows with the content up to four lines', () => {
    expect(fitTextarea(48, opts)).toEqual({ height: 48, scrolls: false })
    expect(fitTextarea(96, opts)).toEqual({ height: 96, scrolls: false })
  })

  it('stops at four lines and scrolls inside', () => {
    expect(fitTextarea(150, opts)).toEqual({ height: 96, scrolls: true })
  })

  it('never goes below one line, even for an empty measurement', () => {
    expect(fitTextarea(0, opts)).toEqual({ height: 24, scrolls: false })
  })
})
