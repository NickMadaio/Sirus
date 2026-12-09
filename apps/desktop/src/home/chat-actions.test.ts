import { describe, expect, it } from 'vitest'
import { freshIds, placeFloating } from './chat-actions.js'

describe('freshIds', () => {
  it('finds ids that were not there before, and none on the first load', () => {
    expect(freshIds(null, ['a', 'b'])).toEqual([])
    expect(freshIds(new Set(['a']), ['b', 'a'])).toEqual(['b'])
    expect(freshIds(new Set(['a', 'b']), ['a'])).toEqual([])
  })
})

describe('placeFloating', () => {
  const viewport = { width: 1000, height: 700 }
  const size = { width: 250, height: 120 }

  it('opens below the anchor, with its right edge on the anchor', () => {
    const at = placeFloating({ top: 100, bottom: 124, right: 600 }, viewport, size)
    expect(at).toEqual({ left: 350, top: 130 })
  })

  it('flips above when there is no room below', () => {
    const at = placeFloating({ top: 640, bottom: 664, right: 600 }, viewport, size)
    expect(at).toEqual({ left: 350, bottom: 700 - 640 + 6 })
  })

  it('stays inside the window on the left', () => {
    const at = placeFloating({ top: 100, bottom: 124, right: 200 }, viewport, size)
    expect(at.left).toBe(8)
  })

  it('stays inside the window on the right', () => {
    const at = placeFloating({ top: 100, bottom: 124, right: 1200 }, viewport, size)
    expect(at.left).toBe(1000 - 8 - 250)
  })
})
