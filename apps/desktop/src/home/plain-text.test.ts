import { describe, expect, it } from 'vitest'
import { toPlainText } from './plain-text.js'

describe('toPlainText', () => {
  it('leaves plain text alone', () => {
    expect(toPlainText('One test needs a fake timer')).toBe('One test needs a fake timer')
  })
  it('strips emphasis and inline code', () => {
    expect(toPlainText('Ran **all** the `tests` and __more__')).toBe('Ran all the tests and more')
  })
  it('strips heading and list markers', () => {
    expect(toPlainText('## Result')).toBe('Result')
    expect(toPlainText('- first\n* second\n1. third')).toBe('first second third')
  })
  it('keeps link text and drops the target', () => {
    expect(toPlainText('See [the docs](https://example.com/a) now')).toBe('See the docs now')
  })
  it('collapses whitespace', () => {
    expect(toPlainText('a\n\n  b')).toBe('a b')
  })
})
