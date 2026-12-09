import { describe, expect, it } from 'vitest'
import { PROMPT_MAX_CHARS, PROMPT_MAX_LINES, isLongPrompt } from './turn-prompt.js'

describe('isLongPrompt', () => {
  it('keeps short prompts whole', () => {
    expect(isLongPrompt('hello')).toBe(false)
    expect(isLongPrompt('a\n'.repeat(PROMPT_MAX_LINES - 1) + 'a')).toBe(false)
  })
  it('flags more than six lines', () => {
    expect(isLongPrompt('a\n'.repeat(PROMPT_MAX_LINES) + 'a')).toBe(true)
  })
  it('flags long text by characters', () => {
    expect(isLongPrompt('x'.repeat(PROMPT_MAX_CHARS))).toBe(false)
    expect(isLongPrompt('x'.repeat(PROMPT_MAX_CHARS + 1))).toBe(true)
  })
  it('counts wrapped lines on an estimated width', () => {
    expect(isLongPrompt(('word '.repeat(17) + '\n').repeat(6))).toBe(true)
  })
  it('ignores trailing blank lines', () => {
    expect(isLongPrompt('a\n\n\n\n\n\n\n\n')).toBe(false)
  })
})
