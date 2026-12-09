import { describe, expect, it } from 'vitest'
import { errorHint } from './error-hint.js'

describe('errorHint', () => {
  it('names the next step for the failures a person can fix', () => {
    expect(errorHint('provider_unreachable', true)).toMatch(/Ollama/)
    expect(errorHint('model_not_found', false)).toMatch(/pull|another model/i)
    expect(errorHint('memory_insufficient', false)).toMatch(/smaller model/)
    expect(errorHint('context_overflow', false)).toMatch(/new chat/i)
  })

  it('falls back on whether the failure is worth retrying', () => {
    expect(errorHint('internal', true)).toMatch(/again/)
    expect(errorHint('internal', false)).toMatch(/new chat/i)
    expect(errorHint(undefined, undefined)).toMatch(/again/)
  })
})
