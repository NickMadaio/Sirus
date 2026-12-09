import { describe, expect, it } from 'vitest'
import {
  SIRUS_ERROR_CODES,
  SirusError,
  SirusErrorDataSchema,
  isSirusError,
  toSirusError,
} from './errors.js'

describe('SirusError', () => {
  it('carries code, message, retryable and cause', () => {
    const cause = new Error('ECONNREFUSED')
    const error = new SirusError('provider_unreachable', 'Ollama is not running', { cause })
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('SirusError')
    expect(error.code).toBe('provider_unreachable')
    expect(error.message).toBe('Ollama is not running')
    expect(error.retryable).toBe(true)
    expect(error.cause).toBe(cause)
  })

  it('uses a per-code retryable default that can be overridden', () => {
    expect(new SirusError('timeout', 't').retryable).toBe(true)
    expect(new SirusError('policy_denied', 'p').retryable).toBe(false)
    expect(new SirusError('timeout', 't', { retryable: false }).retryable).toBe(false)
  })

  it('keeps optional details', () => {
    const error = new SirusError('validation', 'bad', { details: { field: 'city' } })
    expect(error.details).toEqual({ field: 'city' })
  })

  it('serialises to boundary-safe data', () => {
    const data = new SirusError('step_cap', 'Hit 15 steps').toData()
    expect(data).toEqual({ code: 'step_cap', message: 'Hit 15 steps', retryable: false })
    expect(SirusErrorDataSchema.parse(data)).toEqual(data)
  })

  it('includes details in the data when present', () => {
    const data = new SirusError('validation', 'bad', { details: { field: 'x' } }).toData()
    expect(data.details).toEqual({ field: 'x' })
  })
})

describe('SIRUS_ERROR_CODES', () => {
  it.each(SIRUS_ERROR_CODES)('builds a SirusError for %s', (code) => {
    expect(new SirusError(code, 'm').code).toBe(code)
  })

  it('includes the codes the loop depends on', () => {
    expect(SIRUS_ERROR_CODES).toEqual(
      expect.arrayContaining([
        'provider_unreachable',
        'model_not_found',
        'timeout',
        'cancelled',
        'invalid_tool_call',
        'tool_failed',
        'step_cap',
        'loop_detected',
        'context_overflow',
        'policy_denied',
        'validation',
      ]),
    )
  })
})

describe('isSirusError', () => {
  it('recognises SirusError and rejects everything else', () => {
    expect(isSirusError(new SirusError('cancelled', 'c'))).toBe(true)
    expect(isSirusError(new Error('x'))).toBe(false)
    expect(isSirusError({ code: 'cancelled', message: 'c' })).toBe(false)
    expect(isSirusError(null)).toBe(false)
  })
})

describe('toSirusError', () => {
  it('returns a SirusError unchanged', () => {
    const error = new SirusError('timeout', 't')
    expect(toSirusError(error)).toBe(error)
  })

  it('wraps an Error as internal, keeping it as the cause', () => {
    const cause = new Error('boom')
    const wrapped = toSirusError(cause)
    expect(wrapped.code).toBe('internal')
    expect(wrapped.message).toBe('boom')
    expect(wrapped.cause).toBe(cause)
  })

  it('maps an AbortError to cancelled', () => {
    const abort = new DOMException('The operation was aborted', 'AbortError')
    expect(toSirusError(abort).code).toBe('cancelled')
  })

  it('wraps a non-Error value with a fallback code', () => {
    const wrapped = toSirusError('weird', 'tool_failed')
    expect(wrapped.code).toBe('tool_failed')
    expect(wrapped.message).toBe('weird')
  })
})

describe('SirusErrorDataSchema', () => {
  it('rejects an unknown code', () => {
    expect(
      SirusErrorDataSchema.safeParse({ code: 'nope', message: 'm', retryable: false }).success,
    ).toBe(false)
  })
})
