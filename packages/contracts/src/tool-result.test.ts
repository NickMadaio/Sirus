import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Contract } from './primitives.js'
import { ToolResultSchema, toolError, toolOk, type ToolResult } from './tool-result.js'

describe('ToolResultSchema', () => {
  it('accepts a success with data', () => {
    const result = { ok: true, content: '21C, sunny', untrusted: false, data: { tempC: 21 } }
    expect(ToolResultSchema.parse(result)).toEqual(result)
  })

  it('accepts a failure with an error', () => {
    const result = {
      ok: false,
      content: 'Error: no such file',
      untrusted: false,
      error: { code: 'tool_failed', message: 'no such file' },
    }
    expect(ToolResultSchema.parse(result)).toEqual(result)
  })

  it.each([
    ['failure without error', { ok: false, content: 'x', untrusted: false }],
    [
      'success with error',
      { ok: true, content: 'x', untrusted: false, error: { code: 'tool_failed', message: 'm' } },
    ],
    ['missing untrusted', { ok: true, content: 'x' }],
    [
      'unknown error code',
      { ok: false, content: 'x', untrusted: false, error: { code: 'oops', message: 'm' } },
    ],
  ])('rejects %s', (_label, value) => {
    expect(ToolResultSchema.safeParse(value).success).toBe(false)
  })

  it('matches the generic ToolResult type', () => {
    expectTypeOf<Contract<typeof ToolResultSchema>>().toExtend<ToolResult>()
    expectTypeOf<ToolResult>().toExtend<Contract<typeof ToolResultSchema>>()
  })
})

describe('toolOk', () => {
  it('builds a trusted success by default', () => {
    expect(toolOk('done')).toEqual({ ok: true, content: 'done', untrusted: false })
  })

  it('marks untrusted content and keeps typed data', () => {
    const result = toolOk('<html>', { untrusted: true, data: { status: 200 } })
    expect(result).toEqual({ ok: true, content: '<html>', untrusted: true, data: { status: 200 } })
    expectTypeOf(result.data).toEqualTypeOf<{ status: number } | undefined>()
  })
})

describe('toolError', () => {
  it('builds a failure the model can read', () => {
    const result = toolError('timeout', 'search took over 30 s')
    expect(result).toEqual({
      ok: false,
      content: 'Error (timeout): search took over 30 s',
      untrusted: false,
      error: { code: 'timeout', message: 'search took over 30 s' },
    })
    expect(ToolResultSchema.parse(result)).toEqual(result)
  })

  it('accepts custom content', () => {
    expect(toolError('policy_denied', 'denied', { content: 'The user said no.' }).content).toBe(
      'The user said no.',
    )
  })
})
