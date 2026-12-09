import { describe, expect, it } from 'vitest'
import { isStreaming } from './streaming.js'

describe('isStreaming', () => {
  it('is true only while a draft is arriving and no final answer exists', () => {
    expect(isStreaming({ answer: null, draft: 'Hel' })).toBe(true)
    expect(isStreaming({ answer: null, draft: '' })).toBe(false)
    expect(isStreaming({ answer: 'Hello', draft: 'Hel' })).toBe(false)
  })
})
