// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { bridge, homeUrl } from './bridge.js'

afterEach(() => {
  delete window.__SIRUS__
})

describe('bridge', () => {
  it('is empty in a plain browser and exposes the shell hooks when present', () => {
    expect(bridge()).toEqual({})
    const hide = (): void => undefined
    window.__SIRUS__ = { hide }
    expect(bridge().hide).toBe(hide)
  })

  it('builds the home link, keeping mock settings', () => {
    expect(homeUrl('s1', '?mock=1&speed=4&other=x')).toBe('index.html?mock=1&speed=4&session=s1')
    expect(homeUrl(null, '')).toBe('index.html')
    expect(homeUrl('a b', '')).toBe('index.html?session=a+b')
  })
})
