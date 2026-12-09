import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { isSirusError } from './errors.js'
import { parseContract } from './parse.js'

const Schema = z.strictObject({ city: z.string() })

describe('parseContract', () => {
  it('returns the parsed value', () => {
    expect(parseContract(Schema, { city: 'Paris' }, 'weather args')).toEqual({ city: 'Paris' })
  })

  it('throws a validation SirusError naming the contract and the bad field', () => {
    let caught: unknown
    try {
      parseContract(Schema, { city: 3 }, 'weather args')
    } catch (error) {
      caught = error
    }
    expect(isSirusError(caught)).toBe(true)
    if (!isSirusError(caught)) return
    expect(caught.code).toBe('validation')
    expect(caught.message).toMatch(/^Invalid weather args/)
    expect(caught.message).toMatch(/city/)
    expect(caught.details).toMatchObject({ issues: [expect.objectContaining({ path: ['city'] })] })
  })
})
