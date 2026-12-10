import { describe, expect, it } from 'vitest'
import { errorHint, errorTitle } from './error-hint.js'

describe('errorTitle', () => {
  it('maps known codes to a short headline', () => {
    expect(errorTitle('provider_unreachable')).toBe("Can't reach the model")
    expect(errorTitle('model_not_found')).toBe("That model isn't installed")
    expect(errorTitle('memory_insufficient')).toBe('Not enough memory for this model')
    expect(errorTitle('context_overflow')).toBe("The model's context is too small")
    expect(errorHint('context_overflow', true)).toMatch(/longer context/)
    expect(errorHint('context_overflow', true)).not.toMatch(/^Start a new chat/)
    expect(errorTitle('timeout')).toBe('The model took too long')
    expect(errorTitle('load_refused')).toBe("That model isn't loaded")
    expect(errorTitle('wont_fit')).toBe("That model won't fit in memory")
  })

  it('falls back for unknown or missing codes', () => {
    expect(errorTitle('internal')).toBe('Something went wrong')
    expect(errorTitle(undefined)).toBe('Something went wrong')
  })
})

describe('errorHint', () => {
  it('names the next step for the failures a person can fix', () => {
    expect(errorHint('provider_unreachable', true)).toMatch(/Ollama/)
    expect(errorHint('model_not_found', false)).toMatch(/another model/i)
    expect(errorHint('memory_insufficient', false)).toMatch(/smaller model/)
    expect(errorHint('context_overflow', false)).toMatch(/new chat/i)
    expect(errorHint('load_refused', false)).toMatch(/Load it/)
    expect(errorHint('wont_fit', false)).toMatch(/smaller model/)
  })

  it('falls back on whether the failure is worth retrying', () => {
    expect(errorHint('internal', true)).toMatch(/again/i)
    expect(errorHint('internal', false)).toMatch(/new chat/i)
    expect(errorHint(undefined, undefined)).toMatch(/again/i)
  })

  it('keeps hints to one short line', () => {
    for (const code of ['provider_unreachable', 'timeout', 'internal']) {
      expect(errorHint(code, true).length).toBeLessThan(60)
    }
  })
})
