import { describe, expect, it } from 'vitest'
import { keyIntent } from './keys.js'

describe('keyIntent', () => {
  it('Enter sends', () => {
    expect(keyIntent({ key: 'Enter', shiftKey: false })).toBe('send')
  })
  it('Shift+Enter is a new line', () => {
    expect(keyIntent({ key: 'Enter', shiftKey: true })).toBe('none')
  })
  it('Enter during IME composition never sends', () => {
    expect(keyIntent({ key: 'Enter', shiftKey: false, isComposing: true })).toBe('none')
  })
  it('Enter with keyCode 229 (IME commit in WKWebView) never sends', () => {
    expect(keyIntent({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229 })).toBe(
      'none',
    )
  })
  it('Escape hides', () => {
    expect(keyIntent({ key: 'Escape', shiftKey: false })).toBe('hide')
  })
  it('other keys do nothing', () => {
    expect(keyIntent({ key: 'a', shiftKey: false })).toBe('none')
  })
})
