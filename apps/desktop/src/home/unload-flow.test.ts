import { describe, expect, it } from 'vitest'
import {
  confirmBody,
  confirmTitle,
  OTHER_APP_UNLOAD_BODY,
  pointStyle,
  UNLOAD_EVERY_BODY,
} from './unload-flow.js'

const size = { width: 100, height: 50 }
const viewport = { width: 400, height: 300 }

describe('pointStyle', () => {
  it('opens at the point', () => {
    expect(pointStyle({ x: 40, y: 60 }, size, viewport)).toBe('left:40px;top:60px')
  })

  it('stays inside the window on every side', () => {
    expect(pointStyle({ x: 390, y: 290 }, size, viewport)).toBe('left:292px;top:242px')
    expect(pointStyle({ x: -5, y: -5 }, size, viewport)).toBe('left:8px;top:8px')
  })
})

describe('the question', () => {
  it('names the model for one, and never names an app', () => {
    const target = { names: ['m:4b'], allOwned: false }
    expect(confirmTitle(target)).toBe('Unload m:4b?')
    expect(confirmBody(target)).toBe(OTHER_APP_UNLOAD_BODY)
    expect(OTHER_APP_UNLOAD_BODY).toMatch(/^Loaded by another app\./)
  })

  it('asks about every model for the bulk action', () => {
    const target = { names: ['a', 'b'], allOwned: false, every: true }
    expect(confirmTitle(target)).toBe('Unload every model?')
    expect(confirmBody(target)).toBe(UNLOAD_EVERY_BODY)
  })
})
